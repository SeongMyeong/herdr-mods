"""Run configurations for Herdr: find runtimes, suggest configurations, start one.

The view keeps the list in run-configs.json. This helper does what needs the
machine: looking for JDK and Node installs, reading a project's build files,
and turning one saved configuration into a command with its environment.
"""
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys

WINDOWS = os.name == 'nt'
TYPES = ('shell', 'gradle', 'maven', 'java', 'node', 'npm')
MANAGERS = ('npm', 'pnpm', 'yarn', 'bun')
JDWP = '-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005'
SKIPPED = {'node_modules', 'build', 'dist', 'target', 'out', 'vendor', '__pycache__'}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def text(value):
    return value.strip() if isinstance(value, str) else ''


def words(value):
    """Split an argument field the way the user typed it on a command line."""
    value = text(value)
    if not value:
        return []
    try:
        if not WINDOWS:
            return shlex.split(value)
        # Backslashes are path separators on Windows, not escapes.
        return [w[1:-1] if len(w) > 1 and w[0] == w[-1] and w[0] in '"\'' else w
                for w in shlex.split(value, posix=False)]
    except ValueError as error:
        raise ValueError('인수의 따옴표가 닫히지 않았습니다: ' + value) from error


# ---- runtimes ----

def _version_key(version):
    return [int(part) if part.isdigit() else 0 for part in re.split(r'[^0-9]+', version) if part]


def _jdk(home, source):
    """Read a JDK's version from its release file, without starting Java."""
    home = Path(home)
    java = home / 'bin' / ('java.exe' if WINDOWS else 'java')
    if not java.is_file():
        return None
    version = ''
    try:
        for line in (home / 'release').read_text(encoding='utf-8', errors='replace').splitlines():
            key, _, value = line.partition('=')
            if key.strip() == 'JAVA_VERSION':
                version = value.strip().strip('"')
                break
    except OSError:
        pass
    if not version:
        found = re.search(r'(\d+(?:[._]\d+)*)', home.name if home.name != 'Home' else home.parent.parent.name)
        version = found.group(1) if found else '?'
    return {'version': version, 'path': str(home), 'source': source}


def _children(folder):
    try:
        return sorted(p for p in Path(folder).iterdir() if p.is_dir())
    except OSError:
        return []


def jdks(home=None, env=None):
    home = Path(home or Path.home())
    env = os.environ if env is None else env
    found = []

    def add(path, source):
        for candidate in (Path(path) / 'Contents' / 'Home', Path(path)):
            jdk = _jdk(candidate, source)
            if jdk:
                found.append(jdk)
                return

    if env.get('JAVA_HOME'):
        add(env['JAVA_HOME'], 'JAVA_HOME')
    roots = [(home / '.sdkman/candidates/java', 'SDKMAN'), (home / '.jdks', 'IntelliJ'),
             (home / '.asdf/installs/java', 'asdf'), (home / '.local/share/mise/installs/java', 'mise')]
    if sys.platform == 'darwin':
        roots += [(Path('/Library/Java/JavaVirtualMachines'), 'system'),
                  (home / 'Library/Java/JavaVirtualMachines', 'user'),
                  (Path('/opt/homebrew/opt'), 'Homebrew'), (Path('/usr/local/opt'), 'Homebrew')]
    elif WINDOWS:
        for base in filter(None, (env.get('ProgramFiles'), env.get('ProgramW6432'))):
            roots += [(Path(base) / vendor, vendor) for vendor in
                      ('Java', 'Eclipse Adoptium', 'Microsoft', 'Amazon Corretto', 'Zulu', 'BellSoft')]
    else:
        roots.append((Path('/usr/lib/jvm'), 'system'))
    for root, source in roots:
        for child in _children(root):
            if source == 'Homebrew':
                if not child.name.startswith('openjdk'):
                    continue
                child = child / 'libexec/openjdk.jdk'
            if child.name != 'current':
                add(child, source)
    return _unique(found)


def nodes(home=None, env=None):
    home = Path(home or Path.home())
    env = os.environ if env is None else env
    name = 'node.exe' if WINDOWS else 'node'
    found = []

    def add(folder, version, source):
        if (Path(folder) / name).is_file():
            found.append({'version': version.lstrip('v'), 'path': str(folder), 'source': source})

    def versions(root, source, tail=''):
        for child in _children(root):
            if re.match(r'v?\d', child.name):
                add(child / tail if tail else child, child.name, source)

    bin_dir = '' if WINDOWS else 'bin'
    versions(Path(env.get('NVM_DIR') or home / '.nvm') / 'versions/node', 'nvm', bin_dir)
    versions(home / '.volta/tools/image/node', 'Volta', bin_dir)
    versions(home / '.asdf/installs/nodejs', 'asdf', 'bin')
    versions(home / '.local/share/mise/installs/node', 'mise', 'bin')
    for root in (env.get('FNM_DIR'), home / '.local/share/fnm', home / 'Library/Application Support/fnm',
                 Path(env.get('APPDATA') or home) / 'fnm'):
        if root:
            versions(Path(root) / 'node-versions', 'fnm', 'installation' if WINDOWS else 'installation/bin')
    if WINDOWS:
        if env.get('NVM_HOME'):
            versions(Path(env['NVM_HOME']), 'nvm-windows')
        versions(Path(env.get('LOCALAPPDATA') or home) / 'Volta/tools/image/node', 'Volta')
    else:
        for prefix in ('/opt/homebrew/opt', '/usr/local/opt'):
            for child in _children(prefix):
                if child.name == 'node' or child.name.startswith('node@'):
                    add(child / 'bin', child.name.partition('@')[2] or 'latest', 'Homebrew')
    return _unique(found)


def _unique(items):
    seen, result = set(), []
    for item in items:
        key = os.path.normcase(os.path.realpath(item['path']))
        if key not in seen:
            seen.add(key)
            result.append(item)
    return sorted(result, key=lambda item: _version_key(item['version']), reverse=True)


# ---- project detection ----

def _read(path, limit=512 * 1024):
    try:
        with open(path, 'rb') as stream:
            return stream.read(limit).decode('utf-8', errors='replace')
    except OSError:
        return ''


def package_manager(folder, package=None):
    declared = text((package or {}).get('packageManager')).partition('@')[0]
    if declared in MANAGERS:
        return declared
    for lock, manager in (('pnpm-lock.yaml', 'pnpm'), ('yarn.lock', 'yarn'), ('bun.lockb', 'bun'), ('bun.lock', 'bun')):
        if (Path(folder) / lock).is_file():
            return manager
    return 'npm'


def spring_profiles(folder):
    names = set()
    for resources in ('src/main/resources', 'src/main/resources/config', 'config'):
        try:
            for path in (Path(folder) / resources).iterdir():
                found = re.fullmatch(r'application-([A-Za-z0-9_.-]+)\.(?:ya?ml|properties)', path.name)
                if found:
                    names.add(found.group(1))
        except OSError:
            continue
    return sorted(names)


def _node_version(folder):
    for name in ('.nvmrc', '.node-version'):
        value = _read(Path(folder) / name, 200).strip().lstrip('v')
        if re.match(r'\d', value):
            return value.split()[0]
    found = re.search(r'^(?:nodejs|node)\s+v?(\d\S*)', _read(Path(folder) / '.tool-versions', 4000), re.M)
    return found.group(1) if found else ''


def _java_version(folder):
    value = _read(Path(folder) / '.java-version', 200).strip()
    if re.match(r'\d', value):
        return value.split()[0]
    found = re.search(r'^java\s*=?\s*(\d[\w.]*)', _read(Path(folder) / '.sdkmanrc', 4000), re.M)
    if not found:
        found = re.search(r'^java\s+\D*(\d[\w.]*)', _read(Path(folder) / '.tool-versions', 4000), re.M)
    if found:
        return found.group(1)
    # The project SDK IntelliJ runs it with, when its name says the version (temurin-19, corretto-17.0.9, 21).
    misc = re.search(r'project-jdk-name="[^"]*?(\d+(?:\.\d+)*)"', _read(Path(folder) / '.idea' / 'misc.xml', 64000))
    if misc:
        return misc.group(1)
    # Else what the build compiles for.
    build = _read(Path(folder) / 'build.gradle') or _read(Path(folder) / 'build.gradle.kts')
    found = re.search(r'(?:languageVersion\s*=\s*JavaLanguageVersion\.of\(|VERSION_(?:1_)?)(\d+)', build)
    return found.group(1) if found else ''


def _detect_one(folder, label):
    folder = Path(folder)
    out = []

    def add(kind, target, suffix, **more):
        out.append({'name': f'{label}:{suffix}' if label else suffix, 'type': kind, 'cwd': str(folder),
                    'target': target, **{k: v for k, v in more.items() if v}})

    package = None
    raw = _read(folder / 'package.json')
    if raw:
        try:
            package = json.loads(raw)
        except ValueError:
            package = None
    if isinstance(package, dict) and isinstance(package.get('scripts'), dict):
        manager = package_manager(folder, package)
        version = _node_version(folder)
        order = ['dev', 'start', 'serve', 'preview', 'build', 'test']
        scripts = sorted((s for s in package['scripts'] if isinstance(s, str) and s),
                         key=lambda s: (order.index(s) if s in order else len(order), s))
        for script in scripts[:12]:
            add('npm', script, script, packageManager=manager, nodeVersion=version)

    java = _java_version(folder)
    profiles = spring_profiles(folder)
    gradle = _read(folder / 'build.gradle') or _read(folder / 'build.gradle.kts')
    if gradle:
        if 'org.springframework.boot' in gradle:
            add('gradle', 'bootRun', 'bootRun', profilesAvailable=profiles, javaVersion=java)
        elif 'io.quarkus' in gradle:
            add('gradle', 'quarkusDev', 'quarkusDev', javaVersion=java)
        elif re.search(r'''\bapplication\b|id\s*\(?\s*['"]application['"]''', gradle):
            add('gradle', 'run', 'run', javaVersion=java)
    pom = _read(folder / 'pom.xml')
    if pom:
        if 'spring-boot' in pom:
            add('maven', 'spring-boot:run', 'spring-boot:run', profilesAvailable=profiles, javaVersion=java)
        elif 'quarkus' in pom:
            add('maven', 'quarkus:dev', 'quarkus:dev', javaVersion=java)
    return out


# ---- IntelliJ run configurations ----

def _options(node):
    return {o.get('name'): o.get('value') or '' for o in node.findall('option') if o.get('name')}


def _envs(node):
    env = {}
    for item in node.iter('env'):
        name = item.get('name')
        if name and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name):
            env[name] = item.get('value') or ''
    return env


def _idea_path(value, root):
    return os.path.normpath(value.replace('$PROJECT_DIR$', str(root)).replace('$USER_HOME$', str(Path.home())))


def _module_folder(module, root):
    """The folder of an IntelliJ module such as `app.backend.api.main`: Gradle names it
    <root project>.<subproject…>.<source set>; the subproject may sit at any depth."""
    parts = [p for p in module.split('.') if p][:-1] if module.count('.') else [module]
    for start in range(len(parts)):
        folder = root.joinpath(*parts[start:])
        if folder != root and folder.is_dir():
            return folder
    return root


def _gradle_path(folder, root):
    rel = folder.relative_to(root).parts
    return ':' + ':'.join(rel) if rel else ''


def _idea_config(node, root):
    """One <configuration> as a candidate, or None for a kind this view cannot start."""
    kind, name = node.get('type') or '', (node.get('name') or '').strip()
    if not name or node.get('temporary') == 'true' or node.get('default') == 'true':
        return None
    options, env = _options(node), _envs(node)
    common = {'name': name, 'source': 'IntelliJ'}
    if kind == 'SpringBootApplicationConfigurationType':
        module = node.find('module')
        folder = _module_folder(module.get('name') if module is not None else '', root)
        vm = options.get('VM_PARAMETERS', '').strip()
        if vm:
            env['JAVA_TOOL_OPTIONS'] = vm
        jdk = options.get('ALTERNATIVE_JRE_PATH') if options.get('ALTERNATIVE_JRE_PATH_ENABLED') == 'true' else ''
        args = options.get('PROGRAM_PARAMETERS', '').strip()
        if (root / 'gradlew').is_file() or (root / 'build.gradle').is_file() or (root / 'build.gradle.kts').is_file():
            out = {**common, 'type': 'gradle', 'cwd': str(root), 'target': _gradle_path(folder, root) + ':bootRun'}
            if args:
                out['args'] = '--args=' + shlex.quote(args)
        elif (folder / 'pom.xml').is_file() or (root / 'pom.xml').is_file():
            out = {**common, 'type': 'maven', 'cwd': str(folder if (folder / 'pom.xml').is_file() else root),
                   'target': 'spring-boot:run'}
            if args:
                out['args'] = '-Dspring-boot.run.arguments=' + shlex.quote(args)
        else:
            return None
        main_class = options.get('SPRING_BOOT_MAIN_CLASS')
        if main_class:
            out['mainClass'] = main_class
        if options.get('ACTIVE_PROFILES', '').strip():
            out['profiles'] = options['ACTIVE_PROFILES'].strip()
    elif kind == 'GradleRunConfiguration':
        settings = node.find('ExternalSystemSettings')
        if settings is None:
            return None
        values = _options(settings)
        tasks = [o.get('value') for o in settings.iter('option') if o.get('value') and o.get('name') is None]
        if not tasks:
            return None
        cwd = _idea_path(values.get('externalProjectPath') or '$PROJECT_DIR$', root)
        out = {**common, 'type': 'gradle', 'cwd': cwd, 'target': ' '.join(tasks)}
        if values.get('scriptParameters', '').strip():
            out['args'] = values['scriptParameters'].strip()
    elif kind == 'js.build_tools.npm':
        package = node.find('package-json')
        scripts = [s.get('value') for s in node.iter('script') if s.get('value')]
        command = node.find('command')
        if package is None or not scripts or (command is not None and command.get('value') not in (None, 'run')):
            return None
        cwd = os.path.dirname(_idea_path(package.get('value') or '', root))
        out = {**common, 'type': 'npm', 'cwd': cwd, 'target': scripts[0]}
        arguments = node.find('arguments')
        if arguments is not None and (arguments.get('value') or '').strip():
            out['args'] = arguments.get('value').strip()
        manager = node.find('package-manager')
        if manager is not None and os.path.basename(manager.get('value') or '') in MANAGERS:
            out['packageManager'] = os.path.basename(manager.get('value'))
    else:
        return None
    if env:
        out['env'] = env
    if kind == 'SpringBootApplicationConfigurationType' and jdk:
        out['jdk'] = _idea_path(jdk, root)
    return out


def intellij(folder):
    """The run configurations IntelliJ keeps for a project: shared ones in .run and
    .idea/runConfigurations, and the rest in .idea/workspace.xml."""
    import xml.etree.ElementTree as ET
    root = Path(folder)
    files = sorted((root / '.run').glob('*.run.xml')) + sorted((root / '.idea' / 'runConfigurations').glob('*.xml'))
    files.append(root / '.idea' / 'workspace.xml')
    out, seen = [], set()
    for path in files:
        raw = _read(path, 4 * 1024 * 1024)
        if not raw:
            continue
        try:
            document = ET.fromstring(raw)
        except ET.ParseError:
            continue
        holders = [c for c in document.iter('component') if c.get('name') == 'RunManager'] if path.name == 'workspace.xml' \
            else [document]
        for holder in holders:
            for node in holder.iter('configuration'):
                config = _idea_config(node, root)
                if config and config['name'] not in seen:
                    seen.add(config['name'])
                    out.append(config)
    return out


def project_root(folder):
    """The project a folder is in: the nearest folder up with IntelliJ's .idea, else with .git.
    A terminal often works in a subfolder; nothing above the home folder counts."""
    start = Path(folder).resolve()
    home = Path.home().resolve()
    chain = [start, *start.parents]
    chain = [p for p in chain if p != home and (home in p.parents or home not in start.parents)]
    for marker in ('.idea', '.git'):
        for candidate in chain:
            if (candidate / marker).exists():
                return candidate
    return start


def detect(folder):
    """Suggest configurations for a project folder: IntelliJ's own first, then what its build
    files and those of the projects one level below it can run."""
    root = Path(folder)
    if not root.is_dir():
        raise ValueError('프로젝트 폴더를 찾을 수 없습니다: ' + str(folder))
    java = _java_version(root)
    found = [{**c, 'javaVersion': java} if java and c['type'] in ('gradle', 'maven') else c for c in intellij(root)]
    found += _detect_one(root, '')
    for child in _children(root)[:200]:
        if child.name.startswith('.') or child.name in SKIPPED or child.is_symlink():
            continue
        found.extend(_detect_one(child, child.name))
        if len(found) >= 60:
            break
    return found[:60]


# ---- one configuration to a command ----

def load(path):
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return []
    except ValueError as error:
        raise ValueError('run-configs.json이 올바른 JSON이 아닙니다.') from error
    if not isinstance(data, list):
        raise ValueError('run-configs.json은 구성 목록이어야 합니다.')
    return [c for c in data if isinstance(c, dict) and text(c.get('name'))]


def find(configs, name):
    for config in configs:
        if config['name'] == name:
            return config
    raise ValueError('실행 구성을 찾을 수 없습니다: ' + name)


def env_file(path):
    values = {}
    try:
        lines = Path(path).read_text(encoding='utf-8-sig').splitlines()
    except OSError as error:
        raise ValueError('환경 변수 파일을 읽을 수 없습니다: ' + str(path)) from error
    for line in lines:
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.removeprefix('export ').partition('=')
        key, value = key.strip(), value.strip()
        if not sep or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key):
            continue
        if len(value) > 1 and value[0] == value[-1] and value[0] in '"\'':
            value = value[1:-1]
        values[key] = value
    return values


def _wrapper(cwd, name, fallback):
    script = Path(cwd) / (name + ('.bat' if name == 'gradlew' else '.cmd') if WINDOWS else name)
    return str(script) if script.is_file() else fallback


def plan(config, mode='run'):
    """Return what to start: argv, the folder, extra environment and PATH entries."""
    kind = config.get('type') or 'shell'
    if kind not in TYPES:
        raise ValueError('지원하지 않는 구성 종류입니다: ' + str(kind))
    cwd = os.path.expanduser(text(config.get('cwd')))
    if not cwd or not os.path.isdir(cwd):
        raise ValueError('작업 폴더를 찾을 수 없습니다: ' + (cwd or '(비어 있음)'))
    debug = mode == 'debug'
    target, extra, runtime = text(config.get('target')), words(config.get('args')), words(config.get('runtimeArgs'))
    env, path, command = {}, [], None
    main_class = text(config.get('mainClass'))

    if kind == 'shell':
        command = text(config.get('debug')) if debug and text(config.get('debug')) else text(config.get('command'))
        if not command:
            raise ValueError('실행 명령이 비어 있습니다.')
        argv = []
    elif kind == 'gradle':
        argv = [_wrapper(cwd, 'gradlew', 'gradle'), '--console=plain', *(words(target) or ['bootRun']),
                *(['--debug-jvm'] if debug else []), *extra]
        if main_class:
            # bootRun has no option for it: an init script sets it from the environment.
            argv[2:2] = ['-I', str(Path(__file__).resolve().parent / 'boot-main.gradle')]
            env['HERDR_BOOT_MAIN'] = main_class
    elif kind == 'maven':
        goals = words(target) or ['spring-boot:run']
        argv = [_wrapper(cwd, 'mvnw', 'mvn'), *goals, *extra]
        if main_class and any(goal.endswith('spring-boot:run') for goal in goals):
            argv.append('-Dspring-boot.run.main-class=' + main_class)
        if debug and any(goal.endswith('spring-boot:run') for goal in goals):
            argv.append('-Dspring-boot.run.jvmArguments=' + JDWP)
        elif debug:
            env['MAVEN_OPTS'] = JDWP
    elif kind == 'java':
        if not target:
            raise ValueError('실행할 JAR 파일이나 메인 클래스를 입력하세요.')
        launch = ['-jar', target] if target.lower().endswith('.jar') else \
            ['-cp', text(config.get('classpath')) or '.', target]
        argv = ['java', *runtime, *([JDWP] if debug else []), *launch, *extra]
    elif kind == 'node':
        if not target:
            raise ValueError('실행할 스크립트 파일을 입력하세요.')
        argv = ['node', *runtime, *(['--inspect'] if debug else []), target, *extra]
    else:
        if not target:
            raise ValueError('실행할 스크립트 이름을 입력하세요.')
        manager = text(config.get('packageManager'))
        argv = [manager if manager in MANAGERS else package_manager(cwd), 'run', target, *(['--', *extra] if extra else [])]
        options = runtime + (['--inspect'] if debug else [])
        if options:
            env['NODE_OPTIONS'] = ' '.join(options)

    profiles = ','.join(p.strip() for p in text(config.get('profiles')).split(',') if p.strip())
    if profiles and kind in ('gradle', 'maven', 'java'):
        env['SPRING_PROFILES_ACTIVE'] = profiles
    elif profiles and kind in ('node', 'npm'):
        env['NODE_ENV'] = profiles
    if text(config.get('envFile')):
        env.update(env_file(Path(cwd) / os.path.expanduser(text(config['envFile']))))
    if isinstance(config.get('env'), dict):
        env.update({str(k): str(v) for k, v in config['env'].items() if isinstance(k, str) and k})
    jdk = text(config.get('jdk'))
    if jdk and kind != 'shell':
        jdk = os.path.expanduser(jdk)
        env['JAVA_HOME'] = jdk
        path.append(str(Path(jdk) / 'bin'))
    node = text(config.get('node'))
    if node and kind != 'shell':
        path.append(os.path.expanduser(node))
    return {'argv': argv, 'command': command, 'cwd': cwd, 'env': env, 'path': path}


def preview(planned):
    """One line a person can read and paste into a terminal."""
    quote = subprocess.list2cmdline if WINDOWS else shlex.join
    parts = [f'{key}={value}' for key, value in planned['env'].items()]
    return ' '.join(parts + [planned['command'] or quote(planned['argv'])])


def _user_shell():
    shell = os.environ.get('SHELL') or '/bin/sh'
    name = os.path.basename(shell)
    if name in ('bash', 'zsh'):
        # Interactive too: version managers such as nvm and SDKMAN load from .zshrc or .bashrc.
        return [shell, '-l', '-i', '-c']
    return [shell if name in ('sh', 'dash', 'ksh') else '/bin/sh', '-l', '-c']


def start(planned):
    """Replace this process with the configured program, inside its terminal."""
    os.chdir(planned['cwd'])
    if WINDOWS:
        env = dict(os.environ, **planned['env'])
        if planned['path']:
            env['PATH'] = os.pathsep.join(planned['path'] + [env.get('PATH', '')])
        if planned['command']:
            argv = [env.get('ComSpec') or 'cmd.exe', '/d', '/s', '/c', planned['command']]
        else:
            # Resolve .cmd shims such as gradlew.bat, npm.cmd and pnpm.cmd.
            argv = [shutil.which(planned['argv'][0], path=env['PATH']) or planned['argv'][0], *planned['argv'][1:]]
        try:
            sys.exit(subprocess.run(argv, env=env).returncode)
        except KeyboardInterrupt:
            sys.exit(130)
    # The login shell sets up the same PATH as the person's own terminal. Apply this
    # configuration's values after it, so a profile cannot undo the chosen JDK or Node.
    lines = [f'export {key}={shlex.quote(value)}' for key, value in planned['env'].items()
             if re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key)]
    if planned['path']:
        lines.append('export PATH=' + shlex.quote(os.pathsep.join(planned['path'])) + ':"$PATH"')
    if planned['command']:
        os.execv(_user_shell()[0], [*_user_shell(), '\n'.join(lines + [planned['command']])])
    os.execv(_user_shell()[0], [*_user_shell(), '\n'.join(lines + ['exec "$@"']), 'herdr-run', *planned['argv']])


def main(args):
    if WINDOWS:
        for stream in (sys.stdout, sys.stderr):
            stream.reconfigure(encoding='utf-8', errors='replace')
    action, *args = args
    if action == 'runtimes':
        print(compact({'jdk': jdks(), 'node': nodes()}))
    elif action == 'detect':
        root = project_root(args[0]) if Path(args[0]).is_dir() else Path(args[0])
        print(compact({'candidates': detect(str(root)), 'folder': str(root)}))
    elif action in ('plan', 'exec'):
        planned = plan(find(load(args[0]), args[1]), args[2] if len(args) > 2 else 'run')
        if action == 'plan':
            print(compact({**planned, 'preview': preview(planned)}))
        else:
            print('▶ ' + preview(planned), flush=True)
            start(planned)
    else:
        raise ValueError('Unknown command: ' + action)


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)

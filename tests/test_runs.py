import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

MOD = Path(__file__).resolve().parents[1] / 'mods' / 'run-configs'
sys.path.insert(0, str(MOD))
import runs
from support import WINDOWS, posix_only

EXE = '.exe' if WINDOWS else ''


class RunConfigTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='run configs ')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    def touch(self, relative, text=''):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        return path

    def test_finds_jdks_and_node_versions_from_version_managers_without_running_them(self):
        home = self.root / 'home'
        self.touch(f'home/.sdkman/candidates/java/17.0.9-tem/bin/java{EXE}')
        self.touch('home/.sdkman/candidates/java/17.0.9-tem/release', 'IMPLEMENTOR="Eclipse"\nJAVA_VERSION="17.0.9"\n')
        self.touch(f'home/.jdks/corretto-21.0.5/bin/java{EXE}')
        self.touch('home/.jdks/not-a-jdk/readme.txt')
        self.touch(f'home/.nvm/versions/node/v18.17.1/{"" if WINDOWS else "bin/"}node{EXE}')
        self.touch(f'home/.nvm/versions/node/v22.13.1/{"" if WINDOWS else "bin/"}node{EXE}')
        self.touch('home/.nvm/versions/node/v20.0.0/README')
        env = {'NVM_DIR': str(home / '.nvm')}
        jdks = [j for j in runs.jdks(home, env) if j['path'].startswith(str(home))]
        self.assertEqual([(j['version'], j['source']) for j in jdks], [('21.0.5', 'IntelliJ'), ('17.0.9', 'SDKMAN')])
        nodes = [n for n in runs.nodes(home, env) if n['path'].startswith(str(home))]
        self.assertEqual([n['version'] for n in nodes], ['22.13.1', '18.17.1'])
        self.assertTrue((Path(nodes[0]['path']) / f'node{EXE}').is_file())
        # JAVA_HOME pointing at an already listed JDK adds no duplicate.
        again = runs.jdks(home, {'JAVA_HOME': str(home / '.jdks/corretto-21.0.5')})
        self.assertEqual(len([j for j in again if j['path'].startswith(str(home))]), 2)

    def test_detects_scripts_build_tools_profiles_and_requested_versions_one_level_deep(self):
        self.touch('web/package.json', json.dumps({'scripts': {'lint': 'eslint', 'build': 'vite build', 'dev': 'vite'},
                                                  'packageManager': 'pnpm@9.1.0'}))
        self.touch('web/.nvmrc', 'v20.11.0\n')
        self.touch('api/build.gradle.kts', 'plugins { id("org.springframework.boot") version "3.3.0" }')
        self.touch('api/src/main/resources/application-local.yml')
        self.touch('api/src/main/resources/application-prod.properties')
        self.touch('api/src/main/resources/application.yml')
        self.touch('api/.java-version', '21\n')
        self.touch('legacy/pom.xml', '<artifactId>spring-boot-maven-plugin</artifactId>')
        self.touch('node_modules/dep/package.json', json.dumps({'scripts': {'start': 'x'}}))
        self.touch('.hidden/package.json', json.dumps({'scripts': {'start': 'x'}}))
        self.touch('broken/package.json', '{not json')
        self.touch('yarn-app/package.json', json.dumps({'scripts': {'start': 'node .'}}))
        self.touch('yarn-app/yarn.lock')
        found = {c['name']: c for c in runs.detect(self.root)}
        self.assertEqual(list(found), ['api:bootRun', 'legacy:spring-boot:run', 'web:dev', 'web:build', 'web:lint', 'yarn-app:start'])
        self.assertEqual(found['api:bootRun'], {'name': 'api:bootRun', 'type': 'gradle', 'cwd': str(self.root / 'api'),
                                                'target': 'bootRun', 'profilesAvailable': ['local', 'prod'], 'javaVersion': '21'})
        self.assertEqual((found['web:dev']['packageManager'], found['web:dev']['nodeVersion']), ('pnpm', '20.11.0'))
        self.assertEqual(found['yarn-app:start']['packageManager'], 'yarn')
        self.assertEqual(found['legacy:spring-boot:run']['type'], 'maven')
        with self.assertRaises(ValueError):
            runs.detect(self.root / 'missing')

    def test_reads_intellij_run_configurations_as_runnable_candidates(self):
        self.touch('settings.gradle', "rootProject.name = 'shop'\ninclude 'api'\n")
        self.touch('build.gradle', "plugins { id 'org.springframework.boot' }\nsourceCompatibility = JavaVersion.VERSION_17\n")
        self.touch('gradlew', '')
        self.touch('api/build.gradle', '')
        self.touch('web/package.json', '{"scripts": {"dev": "vite"}}')
        self.touch('.idea/misc.xml', '<project><component name="ProjectRootManager" project-jdk-name="temurin-19" /></project>')
        self.touch('.idea/workspace.xml', '''<project version="4">
  <component name="RunManager" selected="Spring Boot.Api(local)">
    <configuration default="true" type="SpringBootApplicationConfigurationType" />
    <configuration name="Api(local)" type="SpringBootApplicationConfigurationType" factoryName="Spring Boot">
      <option name="ACTIVE_PROFILES" value="local,oracledb" />
      <option name="SPRING_BOOT_MAIN_CLASS" value="shop.ApiApp" />
      <option name="VM_PARAMETERS" value="-DSERVER_IP=10.0.0.1" />
      <option name="PROGRAM_PARAMETERS" value="--server.port=9090" />
      <option name="ALTERNATIVE_JRE_PATH_ENABLED" value="true" />
      <option name="ALTERNATIVE_JRE_PATH" value="$USER_HOME$/jdks/17" />
      <module name="shop.api.main" />
      <envs><env name="TZ" value="UTC" /><env name="bad name" value="x" /></envs>
    </configuration>
    <configuration name="shop [clean build]" type="GradleRunConfiguration" factoryName="Gradle">
      <ExternalSystemSettings>
        <option name="externalProjectPath" value="$PROJECT_DIR$" />
        <option name="scriptParameters" value="-x test" />
        <option name="taskNames"><list><option value="clean" /><option value="build" /></list></option>
      </ExternalSystemSettings>
    </configuration>
    <configuration name="shop [bootWar]" type="GradleRunConfiguration" temporary="true">
      <ExternalSystemSettings><option name="taskNames"><list><option value="bootWar" /></list></option></ExternalSystemSettings>
    </configuration>
    <configuration name="Main" type="Application"><option name="MAIN_CLASS_NAME" value="shop.Tool" /></configuration>
  </component>
</project>''')
        self.touch('.run/web dev.run.xml', '''<component name="ProjectRunConfigurationManager">
  <configuration name="web dev" type="js.build_tools.npm">
    <package-json value="$PROJECT_DIR$/web/package.json" />
    <command value="run" />
    <scripts><script value="dev" /></scripts>
    <arguments value="--port 3001" />
    <package-manager value="/usr/local/bin/pnpm" />
  </configuration>
</component>''')
        found = runs.detect(str(self.root))
        idea = [c for c in found if c.get('source') == 'IntelliJ']
        self.assertEqual([c['name'] for c in idea], ['web dev', 'Api(local)', 'shop [clean build]'],
                         "shared ones first; templates, temporary task runs and plain Application ones are skipped")
        self.assertEqual(idea[0], {'name': 'web dev', 'source': 'IntelliJ', 'type': 'npm', 'cwd': str(self.root / 'web'),
                                   'target': 'dev', 'args': '--port 3001', 'packageManager': 'pnpm'})
        self.assertEqual(idea[1], {
            'name': 'Api(local)', 'source': 'IntelliJ', 'type': 'gradle', 'cwd': str(self.root), 'target': ':api:bootRun',
            'args': "--args=--server.port=9090", 'mainClass': 'shop.ApiApp', 'profiles': 'local,oracledb',
            'env': {'TZ': 'UTC', 'JAVA_TOOL_OPTIONS': '-DSERVER_IP=10.0.0.1'},
            'jdk': os.path.normpath(str(Path.home() / 'jdks/17')), 'javaVersion': '19'})
        self.assertEqual({k: idea[2][k] for k in ('target', 'args', 'cwd')},
                         {'target': 'clean build', 'args': '-x test', 'cwd': str(self.root)})
        self.assertIn('web:dev', [c['name'] for c in found], "the build files are still read")
        # Without IntelliJ's SDK name, the build says the version.
        (self.root / '.idea/misc.xml').unlink()
        self.assertEqual(runs.detect(str(self.root))[1]['javaVersion'], '17')

    def test_a_terminal_in_a_subfolder_finds_its_project_root(self):
        self.touch('repo/.git/HEAD', 'ref')
        self.touch('repo/app/.idea/workspace.xml', '<project />')
        self.touch('repo/app/src/main/x.java', '')
        self.assertEqual(runs.project_root(self.root / 'repo/app/src/main'), self.root / 'repo/app', "IntelliJ's project wins")
        self.assertEqual(runs.project_root(self.root / 'repo/docs' if (self.root / 'repo/docs').mkdir() is None else None),
                         self.root / 'repo')
        (self.root / 'loose').mkdir()
        self.assertEqual(runs.project_root(self.root / 'loose'), self.root / 'loose', "no project: the folder itself")

    def test_a_main_class_reaches_boot_run_and_spring_boot_run(self):
        self.touch('gradlew', '')
        planned = runs.plan({'type': 'gradle', 'cwd': str(self.root), 'target': ':api:bootRun', 'mainClass': 'shop.ApiApp'})
        script = str(MOD / 'boot-main.gradle')
        self.assertEqual(planned['argv'][1:5], ['--console=plain', '-I', script, ':api:bootRun'])
        self.assertTrue(Path(script).is_file())
        self.assertEqual(planned['env']['HERDR_BOOT_MAIN'], 'shop.ApiApp')
        planned = runs.plan({'type': 'maven', 'cwd': str(self.root), 'mainClass': 'shop.ApiApp'})
        self.assertIn('-Dspring-boot.run.main-class=shop.ApiApp', planned['argv'])
        self.assertNotIn('-I', runs.plan({'type': 'gradle', 'cwd': str(self.root)})['argv'])

    def test_plans_each_type_with_its_runtime_profiles_and_debug_switch(self):
        cwd = str(self.root)
        jdk = str(self.root / 'jdk21')
        gradle = runs.plan({'type': 'gradle', 'cwd': cwd, 'target': 'bootRun', 'args': "--args='--server.port=9090 --x=y'",
                            'profiles': ' local , dev ', 'jdk': jdk, 'env': {'A': 'b c'}}, 'debug')
        self.assertEqual(gradle['argv'][1:4], ['--console=plain', 'bootRun', '--debug-jvm'])
        self.assertEqual(gradle['argv'][0], 'gradle', 'no wrapper in the folder')
        self.assertEqual(gradle['env'], {'SPRING_PROFILES_ACTIVE': 'local,dev', 'A': 'b c', 'JAVA_HOME': jdk})
        self.assertEqual(gradle['path'], [str(Path(jdk) / 'bin')])
        if not WINDOWS:
            self.assertEqual(gradle['argv'][4], '--args=--server.port=9090 --x=y')
        wrapper = self.touch('gradlew.bat' if WINDOWS else 'gradlew')
        self.assertEqual(runs.plan({'type': 'gradle', 'cwd': cwd})['argv'], [str(wrapper), '--console=plain', 'bootRun'])

        maven = runs.plan({'type': 'maven', 'cwd': cwd}, 'debug')
        self.assertEqual(maven['argv'], ['mvn', 'spring-boot:run', '-Dspring-boot.run.jvmArguments=' + runs.JDWP])
        self.assertEqual(runs.plan({'type': 'maven', 'cwd': cwd, 'target': 'quarkus:dev'}, 'debug')['env'], {'MAVEN_OPTS': runs.JDWP})

        jar = runs.plan({'type': 'java', 'cwd': cwd, 'target': 'build/app.jar', 'runtimeArgs': '-Xmx1g', 'args': '--port 1'}, 'debug')
        self.assertEqual(jar['argv'], ['java', '-Xmx1g', runs.JDWP, '-jar', 'build/app.jar', '--port', '1'])
        main = runs.plan({'type': 'java', 'cwd': cwd, 'target': 'com.example.Main', 'classpath': 'out'})
        self.assertEqual(main['argv'], ['java', '-cp', 'out', 'com.example.Main'])

        node = runs.plan({'type': 'node', 'cwd': cwd, 'target': 'server.js', 'profiles': 'development', 'node': '/n/bin'}, 'debug')
        self.assertEqual((node['argv'], node['env'], node['path']),
                         (['node', '--inspect', 'server.js'], {'NODE_ENV': 'development'}, ['/n/bin']))
        self.touch('pnpm-lock.yaml')
        npm = runs.plan({'type': 'npm', 'cwd': cwd, 'target': 'dev', 'args': '--port 3001', 'runtimeArgs': '--max-old-space-size=4096'}, 'debug')
        self.assertEqual(npm['argv'], ['pnpm', 'run', 'dev', '--', '--port', '3001'])
        self.assertEqual(npm['env'], {'NODE_OPTIONS': '--max-old-space-size=4096 --inspect'})
        self.assertEqual(runs.plan({'type': 'npm', 'cwd': cwd, 'target': 'dev', 'packageManager': 'bun'})['argv'], ['bun', 'run', 'dev'])

    def test_legacy_shell_configurations_keep_their_run_and_debug_commands(self):
        legacy = {'name': 'frontend-dev', 'cwd': str(self.root), 'command': 'pnpm run dev', 'debug': 'NODE_OPTIONS=--inspect pnpm run dev',
                  'jdk': '/ignored/for/shell'}
        self.assertEqual(runs.plan(legacy)['command'], 'pnpm run dev')
        debug = runs.plan(legacy, 'debug')
        self.assertEqual((debug['command'], debug['argv'], debug['path']), ('NODE_OPTIONS=--inspect pnpm run dev', [], []))
        self.assertEqual(runs.plan({**legacy, 'debug': ''}, 'debug')['command'], 'pnpm run dev')
        self.assertEqual(runs.preview(runs.plan({**legacy, 'env': {'PORT': '1'}})), 'PORT=1 pnpm run dev')

    def test_reports_what_is_missing_instead_of_starting_something_else(self):
        cwd = str(self.root)
        for config in [{'cwd': cwd}, {'type': 'java', 'cwd': cwd}, {'type': 'node', 'cwd': cwd}, {'type': 'npm', 'cwd': cwd},
                       {'type': 'gradle', 'cwd': str(self.root / 'missing')}, {'type': 'gradle'}, {'type': 'docker', 'cwd': cwd},
                       {'type': 'node', 'cwd': cwd, 'target': 'a.js', 'args': '"unclosed'},
                       {'type': 'node', 'cwd': cwd, 'target': 'a.js', 'envFile': 'missing.env'}]:
            with self.subTest(config=config), self.assertRaises(ValueError):
                runs.plan(config)
        configs = self.touch('configs.json', '{"not": "a list"}')
        with self.assertRaises(ValueError):
            runs.load(configs)
        configs.write_text('[{"name": "a", "cwd": "."}, {"cwd": "nameless"}, 3]', encoding='utf-8')
        self.assertEqual([c['name'] for c in runs.load(configs)], ['a'])
        self.assertEqual(runs.load(self.root / 'absent.json'), [])
        with self.assertRaises(ValueError):
            runs.find(runs.load(configs), 'b')

    def test_env_file_values_lose_to_the_configuration_and_skip_comments(self):
        self.touch('.env.local', '\ufeff# comment\nexport API="http://x y"\nPORT=1\nEMPTY=\nbad line\n1X=no\nQ=\'s\'\n')
        planned = runs.plan({'type': 'node', 'cwd': str(self.root), 'target': 'a.js', 'envFile': '.env.local', 'env': {'PORT': '2'}})
        self.assertEqual(planned['env'], {'API': 'http://x y', 'PORT': '2', 'EMPTY': '', 'Q': 's'})

    def run_config(self, config, mode='run', env=None):
        path = self.touch('run-configs.json', json.dumps([config]))
        return subprocess.run([sys.executable, str(MOD / 'runs.py'), 'exec', str(path), config['name'], mode], capture_output=True,
                              text=True, encoding='utf-8', timeout=60, env={**os.environ, **(env or {})}, stdin=subprocess.DEVNULL)

    def test_exec_runs_in_the_folder_with_the_configured_environment_and_path_first(self):
        tools = self.root / 'tools dir'
        tools.mkdir()
        script = self.touch('show.py', 'import os, shutil, sys\n'
                            'print(os.getcwd() == sys.argv[1], os.environ["A"], os.environ["NODE_ENV"], sys.argv[2])\n'
                            'print(os.environ["PATH"].split(os.pathsep)[0] == sys.argv[3])\n')
        # `node` stands in for any runtime: this configuration's PATH entry must win.
        if WINDOWS:
            (tools / 'node.cmd').write_text(f'@"{sys.executable}" %*\r\n', encoding='utf-8', newline='')
        else:
            (tools / 'node').write_text(f'#!/bin/sh\nexec "{sys.executable}" "$@"\n', encoding='utf-8')
            (tools / 'node').chmod(0o700)
        config = {'name': 'show', 'type': 'node', 'cwd': str(self.root), 'target': str(script), 'node': str(tools),
                  'profiles': 'test', 'env': {'A': "it's $HOME"}, 'args': f'"{self.root}" "two words" "{tools}"'}
        if WINDOWS:
            config['args'] = subprocess.list2cmdline([str(self.root), 'two words', str(tools)])
        result = self.run_config(config, env={'SHELL': '/bin/sh'})
        self.assertEqual(result.returncode, 0, result.stderr)
        lines = result.stdout.splitlines()
        self.assertTrue(lines[0].startswith('▶ '), lines)
        self.assertEqual(lines[-2:], ["True it's $HOME test two words", 'True'])

    @posix_only
    def test_exec_shell_command_runs_through_the_login_shell_and_passes_exit_codes(self):
        config = {'name': 'sh', 'cwd': str(self.root), 'command': 'echo "$GREETING from $(basename "$PWD")"; exit 7',
                  'env': {'GREETING': 'hi'}}
        result = self.run_config(config, env={'SHELL': '/bin/sh'})
        self.assertEqual(result.returncode, 7, result.stderr)
        self.assertIn('hi from ' + self.root.name, result.stdout)

    def test_cli_reports_errors_as_text_and_lists_runtimes_as_json(self):
        path = self.touch('run-configs.json', json.dumps([{'name': 'a', 'type': 'java', 'cwd': str(self.root)}]))
        result = subprocess.run([sys.executable, str(MOD / 'runs.py'), 'plan', str(path), 'a'], capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(result.returncode, 1)
        self.assertIn('JAR', result.stderr)
        listed = subprocess.run([sys.executable, str(MOD / 'runs.py'), 'runtimes'], capture_output=True, text=True, encoding='utf-8', check=True)
        self.assertEqual(sorted(json.loads(listed.stdout)), ['jdk', 'node'])


if __name__ == '__main__':
    unittest.main()

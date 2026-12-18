"""Build the same installable archive locally and in GitHub Releases."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
MODS = ROOT / 'mods'
if __name__ == '__main__':
    archive = ROOT / 'dist' / 'herdr-mods.zip'
    archive.parent.mkdir(exist_ok=True)
    release_files = [ROOT / name for name in (
        'README.md', 'README.ko.md', 'README.ja.md', 'README.zh-CN.md',
        'install.py', 'Herdr에 적용.command', 'install-windows.cmd',
    )]
    release_files.extend(ROOT / 'docs/images' / name for name in (
        'herdr-banner.svg', 'herdr-agent-party.png', 'herdr-character-launch.png', 'herdr-session-tree.png',
        'herdr-preview-history.png',
    ))
    release_files.extend(sorted(
        path for path in MODS.rglob("*")
        if path.is_file() and path.suffix in {'.py', '.js', '.json', '.svg'}
        and path.name != 'jsconfig.json' and not any(p.startswith('.') for p in path.relative_to(MODS).parts)
    ))
    with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as bundle:
        for path in release_files:
            member = Path('herdr-mods') / path.relative_to(ROOT)
            if path.suffix == '.command':
                info = ZipInfo.from_file(path, member.as_posix())
                info.external_attr = 0o100755 << 16
                bundle.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED)
            else:
                bundle.write(path, member.as_posix())
    print(archive)

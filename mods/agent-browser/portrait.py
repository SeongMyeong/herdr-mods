"""Import a selected raster portrait into the current Herdr profile."""
import hashlib
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

_LIMIT = 5 * 1024 * 1024


def _format(data):
    if (data.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') and
            data.endswith(b'\x00\x00\x00\x00IEND\xaeB\x60\x82') and b'IDAT' in data):
        return 'png', int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')
    if data.startswith(b'\xff\xd8') and data.endswith(b'\xff\xd9'):
        # Walk length-prefixed JPEG headers up to the frame dimensions.
        pos = 2
        while pos + 9 <= len(data) and data[pos] == 255:
            pos += 1
            if data[pos] == 255:
                continue
            size = int.from_bytes(data[pos+1:pos+3], 'big')
            if size < 2 or pos + 1 + size > len(data):
                break
            if data[pos] in (0xc0, 0xc1, 0xc2) and size >= 8:
                return 'jpg', int.from_bytes(data[pos+6:pos+8], 'big'), int.from_bytes(data[pos+4:pos+6], 'big')
            pos += 1 + size
    raise ValueError('PNG 또는 JPEG 이미지를 선택하세요.')


def import_portrait(source):
    path = Path(source)
    if not path.is_absolute() or path.is_symlink() or not path.is_file():
        raise ValueError('로컬 이미지 파일을 선택하세요.')
    with path.open('rb') as stream:
        data = stream.read(_LIMIT + 1)
    if len(data) > _LIMIT:
        raise ValueError('5 MB 이하의 이미지를 선택하세요.')
    ext, width, height = _format(data)
    if not (0 < width <= 4096 and 0 < height <= 4096):
        raise ValueError('가로와 세로가 각각 4096픽셀 이하인 이미지를 선택하세요.')
    relative = Path('data/agent-browser/portraits') / (hashlib.sha256(data).hexdigest() + '.' + ext)
    dest = Path(os.environ['HERDR_APP_HOME']) / relative
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not dest.is_file() or dest.is_symlink():
        with NamedTemporaryFile(dir=dest.parent,delete=False) as tmp:
            tmp.write(data)
        try:
            # Windows can only rename a closed file.
            os.replace(tmp.name,dest)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    return {'path':relative.as_posix()}

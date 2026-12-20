# PC 실행기 zip 안의 파일을 교체한다(나머지 파일은 그대로). 내용이 모두 같으면 zip 을 건드리지 않는다.
# 사용: python tools/update-pc-zip.py <rhythm-game-pc.zip> "zip안경로=파일" ...
import os, sys, time, zipfile

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

zip_path = sys.argv[1]
replace = dict(a.split('=', 1) for a in sys.argv[2:])
now = time.localtime()[:6]


def real_name(info):  # UTF-8 표시 없이 저장된 한글 이름(cp437 로 읽힘)을 바로잡는다
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode('cp437').decode('utf-8')
    except UnicodeError:
        return info.filename


with zipfile.ZipFile(zip_path) as src:
    infos = [(real_name(i), i) for i in src.infolist()]
    names = [n for n, _ in infos]
    missing = [n for n in replace if n not in names]
    new_data = {n: open(p, 'rb').read() for n, p in replace.items()}
    changed = [n for n, i in infos if n in new_data and src.read(i) != new_data[n]]
    if not changed and not missing and all(i.flag_bits & 0x800 or i.filename.isascii() for _, i in infos):
        print('zip: 바뀐 파일 없음')
        sys.exit(0)
    tmp = zip_path + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as dst:
        for name, info in infos:
            new = zipfile.ZipInfo(name, now if name in changed else info.date_time)
            new.compress_type = zipfile.ZIP_DEFLATED
            new.external_attr = info.external_attr
            dst.writestr(new, new_data[name] if name in changed else src.read(info))  # 한글 이름은 UTF-8 표시와 함께 저장됨
        for name in missing:  # 새로 생긴 파일은 추가
            new = zipfile.ZipInfo(name, now)
            new.compress_type = zipfile.ZIP_DEFLATED
            dst.writestr(new, new_data[name])
os.replace(tmp, zip_path)
print('zip 갱신: ' + (', '.join(changed + missing) or '파일 이름 표시만'))

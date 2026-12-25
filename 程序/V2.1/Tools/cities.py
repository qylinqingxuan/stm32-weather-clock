"""导入心知天气 V3 实况接口验证通过的地点。"""
import csv
import re
import sys
from pathlib import Path

# 输入实测 CSV，输出供配网页打包的城市列表。
src = Path(sys.argv[1])
dst = Path(__file__).resolve().parents[1] / 'Web' / 'cities.csv'
groups = {}
seen = set()
# 只导入实况接口返回同一 ID 的地点；保持按省份分组。
with src.open(encoding='utf-8-sig', newline='') as stream:
    for row in csv.DictReader(stream):
        province = row['省级地区']
        label = row['城市简称']
        code = row['城市V3 ID']
        admin = row['行政归属（心知城市表）']
        final_name = admin.rsplit('/', 1)[-1]
        if final_name.endswith(('自治区', '自治州', '地区', '盟', '群岛')):
            label = final_name
        assert row['实况接口结果'] == '可查（返回同一ID）'
        assert re.fullmatch('[0123456789BCDEFGHJKMNPQRSTUVWXYZ]{12}', code)
        assert code not in seen
        seen.add(code)
        groups.setdefault(province, []).append((province, label, code, admin, 'V3 实况'))
# 检查总数和直辖市规则，防止把区县意外加入列表。
assert len(seen) == 372 and len(groups) == 34
for province, code in {'北京':'WX4FBXXFKE4F', '天津':'WWGQDCW6TBW1',
                       '上海':'WTW3SJ5ZBJUY', '重庆':'WM7B0X53DZW2'}.items():
    assert [(r[1], r[2]) for r in groups[province]] == [(province, code)]
assert {r[1] for r in groups['台湾']} == {'台北', '高雄', '苗栗'}
with dst.open('w', encoding='utf-8-sig', newline='') as stream:
    writer = csv.writer(stream)
    writer.writerow(['省级','市级','城市ID','行政归属','来源'])
    writer.writerows(row for group in groups.values() for row in group)
print(f'{len(seen)} verified places in {len(groups)} groups')

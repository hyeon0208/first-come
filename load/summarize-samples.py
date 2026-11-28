#!/usr/bin/env python3
# run-baseline.sh가 남긴 5초 표본(samples-*.txt)을 단계마다 한 줄로 요약한다.
#   python3 load/summarize-samples.py load/results/<날짜>-raw
# compose 표본(docker stats)과 k3d 표본(파드 cgroup 값)을 모두 읽는다. 백엔드가 여러 대면 CPU는 파드 하나의 평균이다.
# 출력: 풀 대기 평균/최대, 풀 시간 초과 증가분, 백엔드 CPU 평균/메모리 최대, MySQL CPU 평균/최대, 행 잠금 대기 증가분,
#       그리고 통과 판정(전체 요청 p95 ≤ 2초, p99 ≤ 5초, 연습 실패 0건, 풀 시간 초과 0건)
import glob
import json
import os
import re
import sys


def mib(text):
    value, unit = re.match(r'([\d.]+)(\w+)', text).groups()
    return float(value) * {'KiB': 1 / 1024, 'MiB': 1, 'GiB': 1024}.get(unit, 1)


def status(line):
    return {k: int(v) for k, v in re.findall(r'(\w+)=(\d+)', line)}


def summarize(path):
    pending, backend_cpu, backend_mem, mysql_cpu = [], [], [], []
    start = end = {}
    timeouts = []
    cgroups = {}
    for line in open(path, encoding='utf-8'):
        if line.startswith('시작 mysql'):
            start = status(line)
        elif line.startswith('끝 mysql'):
            end = status(line)
        elif line.startswith(('시작 pool', '끝 pool')):
            m = re.search(r'timeout=([\d.]+)', line)
            if m:
                timeouts.append(float(m.group(1)))
        elif ' cgroup ' in line:
            # k3d 표본. 누적 값이라 파드마다 모아 두고 아래에서 앞뒤 차이로 CPU를 구한다.
            pod = line.split()[2]
            values = dict(re.findall(r'(\w+) (\d+)', line.split(pod, 1)[1]))
            if 'usage_usec' in values and 'at' in values:
                cgroups.setdefault(pod, []).append(values)
        elif ' pool ' in line:
            m = re.search(r'pending=([\d.]+)', line)
            if m:
                pending.append(float(m.group(1)))
        elif 'backend-1 cpu=' in line:
            m = re.search(r'cpu=([\d.]+)% mem=(\S+)', line)
            backend_cpu.append(float(m.group(1)))
            backend_mem.append(mib(m.group(2)))
        elif 'mysql-1 cpu=' in line:
            mysql_cpu.append(float(re.search(r'cpu=([\d.]+)%', line).group(1)))
    throttled = 0
    for pod, rows in cgroups.items():
        for before, after in zip(rows, rows[1:]):
            seconds = (int(after['at']) - int(before['at'])) / 1e9
            used = int(after['usage_usec']) - int(before['usage_usec'])
            # 파드가 다시 뜨면 누적 값이 줄어든다. 그 구간은 버린다.
            if seconds <= 0 or used < 0:
                continue
            percent = used / 1e6 / seconds * 100
            if pod.startswith('backend'):
                backend_cpu.append(percent)
                backend_mem.append(int(after['mem']) / 1024 / 1024)
            elif pod.startswith('mysql'):
                mysql_cpu.append(percent)
        if pod.startswith('backend') and len(rows) > 1:
            throttled += max(0, int(rows[-1]['nr_throttled']) - int(rows[0]['nr_throttled']))
    avg = lambda xs: sum(xs) / len(xs) if xs else 0
    lock_waits = end.get('Innodb_row_lock_waits', 0) - start.get('Innodb_row_lock_waits', 0)
    pool_timeouts = timeouts[-1] - timeouts[0] if len(timeouts) == 2 else None
    throttle_text = f'백엔드 CPU 상한에 걸린 횟수 {throttled:,}회 | ' if cgroups else ''
    return verdict(path, pool_timeouts) + (
        f'풀 대기 {avg(pending):,.0f} / {max(pending, default=0):,.0f} | '
        f'풀 시간 초과 {"모름" if pool_timeouts is None else f"{pool_timeouts:,.0f}건"} | '
        f'백엔드 CPU {avg(backend_cpu):.0f}% / 메모리 {max(backend_mem, default=0):,.0f}MiB | '
        f'{throttle_text}'
        f'MySQL CPU {avg(mysql_cpu):.0f}% / {max(mysql_cpu, default=0):.0f}% | '
        f'행 잠금 대기 {lock_waits}회 | 표본 {len(pending)}개'
    )


# k6 요약(summary-*.json)과 풀 시간 초과로 통과 여부를 정한다. 값을 못 읽으면 통과로 치지 않는다.
def verdict(path, pool_timeouts):
    summary = path.replace('samples-', 'summary-')[:-4] + '.json'
    if not os.path.exists(summary) or pool_timeouts is None:
        return '판정 못 함 | '
    metrics = json.load(open(summary, encoding='utf-8'))['metrics']
    duration = metrics['http_req_duration']['values']
    p95, p99 = duration['p(95)'], duration['p(99)']
    failed = metrics.get('practice_failed', {}).get('values', {}).get('count', 0)
    passed = p95 <= 2000 and p99 <= 5000 and failed == 0 and pool_timeouts == 0
    return f'{"통과" if passed else "실패"} | p95 {p95:,.0f}ms p99 {p99:,.0f}ms 연습 실패 {failed:.0f}건 | '


for path in sorted(glob.glob(os.path.join(sys.argv[1], 'samples-*.txt'))):
    print(f'{os.path.basename(path)[8:-4]:<27} {summarize(path)}')

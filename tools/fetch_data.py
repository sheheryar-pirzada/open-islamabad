# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Download the raw map data into data/. Files already there are skipped.

    uv run tools/fetch_data.py
"""
import concurrent.futures as cf
import csv
import io
import urllib.request
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DEM = "https://copernicus-dem-30m.s3.amazonaws.com"
MS_INDEX = "https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv"
MS_QUADKEYS = {"123102311", "123102313", "123103200", "123103202"}


def fetch(job):
    url, path = job
    if path.exists():
        return f"have {path.name}"
    part = path.with_name(path.name + ".part")
    urllib.request.urlretrieve(url, part)
    part.replace(path)
    return f"got  {path.name}"


def main():
    DATA.mkdir(exist_ok=True)
    jobs = [("https://download.geofabrik.de/asia/pakistan-latest.osm.pbf", DATA / "pakistan-latest.osm.pbf")]
    for east in ("072", "073"):
        name = f"Copernicus_DSM_COG_10_N33_00_E{east}_00_DEM"
        jobs.append((f"{DEM}/{name}/{name}.tif", DATA / f"{name}.tif"))
    index = urllib.request.urlopen(MS_INDEX, timeout=60).read().decode()
    for row in csv.DictReader(io.StringIO(index)):
        if row["Location"] == "Pakistan" and row["QuadKey"].zfill(9) in MS_QUADKEYS:
            jobs.append((row["Url"], DATA / f"ms-buildings-Pakistan-{row['QuadKey']}.csv.gz"))
    with cf.ThreadPoolExecutor(4) as pool:
        for line in pool.map(fetch, jobs):
            print(line)


if __name__ == "__main__":
    main()

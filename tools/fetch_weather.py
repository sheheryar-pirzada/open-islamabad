# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Download Islamabad weather and climate into data/weather and public/weather.

    uv run tools/fetch_weather.py
    uv run tools/fetch_weather.py --refresh
"""
import json
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "weather"
OUT = ROOT / "public" / "weather"

LAT, LON = 33.70, 73.06
TZ = "Asia/Karachi"
PERIOD = (1991, 2020)

FORECAST = "https://api.open-meteo.com/v1/forecast"
ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"

CURRENT = [
    "temperature_2m", "relative_humidity_2m", "dew_point_2m", "precipitation", "rain",
    "weather_code", "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
    "visibility", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "pressure_msl",
    "is_day", "shortwave_radiation_instant", "direct_radiation_instant", "diffuse_radiation_instant",
]
HOURLY = [
    "temperature_2m", "relative_humidity_2m", "dew_point_2m", "precipitation", "rain",
    "weather_code", "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
    "visibility", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "pressure_msl",
    "is_day", "precipitation_probability",
    "shortwave_radiation", "direct_radiation", "diffuse_radiation",
]
DAILY = [
    "weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "rain_sum",
    "precipitation_hours", "sunrise", "sunset", "daylight_duration", "sunshine_duration",
    "wind_speed_10m_max", "wind_direction_10m_dominant", "shortwave_radiation_sum",
]
HISTORY = [
    "weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "rain_sum",
    "precipitation_hours", "sunrise", "sunset", "sunshine_duration", "daylight_duration",
    "wind_speed_10m_max", "wind_direction_10m_dominant", "shortwave_radiation_sum",
]


def get(url, params):
    query = urllib.parse.urlencode(params, doseq=True)
    with urllib.request.urlopen(f"{url}?{query}", timeout=120) as res:
        data = json.loads(res.read().decode())
    if data.get("error"):
        raise RuntimeError(data.get("reason", "weather request failed"))
    return data


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def forecast():
    return get(FORECAST, {
        "latitude": LAT,
        "longitude": LON,
        "timezone": TZ,
        "forecast_days": 7,
        "wind_speed_unit": "kmh",
        "current": ",".join(CURRENT),
        "hourly": ",".join(HOURLY),
        "daily": ",".join(DAILY),
    })


def history():
    return get(ARCHIVE, {
        "latitude": LAT,
        "longitude": LON,
        "timezone": TZ,
        "start_date": f"{PERIOD[0]}-01-01",
        "end_date": f"{PERIOD[1]}-12-31",
        "daily": ",".join(HISTORY),
    })


def climate(raw):
    daily = raw["daily"]
    buckets = {month: defaultdict(list) for month in range(1, 13)}
    for i, day in enumerate(daily["time"]):
        month = int(day[5:7])
        high = daily["temperature_2m_max"][i]
        low = daily["temperature_2m_min"][i]
        rain = daily["precipitation_sum"][i] or 0
        sun = daily["sunshine_duration"][i] or 0
        wind = daily["wind_speed_10m_max"][i] or 0
        if high is None or low is None:
            continue
        b = buckets[month]
        b["high"].append(high)
        b["low"].append(low)
        b["rain"].append(rain)
        b["rain_day"].append(1 if rain >= 1 else 0)
        b["sun"].append(sun / 3600)
        b["wind"].append(wind)
        b["years"].append(int(day[:4]))

    months = []
    for month in range(1, 13):
        b = buckets[month]
        years = max(len(set(b["years"])), 1)
        months.append({
            "month": month,
            "temperatureMax": round(sum(b["high"]) / len(b["high"]), 1),
            "temperatureMin": round(sum(b["low"]) / len(b["low"]), 1),
            "temperatureMean": round((sum(b["high"]) + sum(b["low"])) / (2 * len(b["high"])), 1),
            "precipitation": round(sum(b["rain"]) / years, 1),
            "rainDays": round(sum(b["rain_day"]) / years, 1),
            "sunshineHours": round(sum(b["sun"]) / len(b["sun"]), 1),
            "windMax": round(sum(b["wind"]) / len(b["wind"]), 1),
        })
    return {
        "place": "Islamabad",
        "latitude": raw.get("latitude", LAT),
        "longitude": raw.get("longitude", LON),
        "elevation": raw.get("elevation", 549),
        "period": list(PERIOD),
        "source": "Open-Meteo ERA5 archive, monthly means 1991-2020. Fog is omitted: this archive does not report it.",
        "months": months,
    }


def summarise(live, normals):
    now = live["current"]
    day = live["daily"]
    month = normals["months"][int(now["time"][5:7]) - 1]
    print(f"Islamabad  {now['time']}  {live['timezone']}")
    print(f"now        {now['temperature_2m']}°C  {now['weather_code']}  "
          f"cloud {now['cloud_cover']}%  vis {now['visibility']} m  "
          f"wind {now['wind_speed_10m']} km/h")
    print(f"today      rise {day['sunrise'][0][11:]}  set {day['sunset'][0][11:]}  "
          f"{day['temperature_2m_min'][0]}–{day['temperature_2m_max'][0]}°C")
    print(f"climate    month {month['month']}: "
          f"{month['temperatureMin']}–{month['temperatureMax']}°C  "
          f"rain {month['precipitation']} mm  sun {month['sunshineHours']} h")


def main():
    refresh = "--refresh" in sys.argv
    DATA.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    live = forecast()
    write(DATA / "forecast.json", live)
    write(OUT / "forecast.json", live)
    print(f"got  forecast.json")

    raw_path = DATA / "history-1991-2020.json"
    climate_path = DATA / "climate.json"
    if refresh or not raw_path.exists():
        raw = history()
        write(raw_path, raw)
        print("got  history-1991-2020.json")
    else:
        raw = json.loads(raw_path.read_text())
        print("have history-1991-2020.json")

    normals = climate(raw)
    write(climate_path, normals)
    write(OUT / "climate.json", normals)
    print("wrote climate.json")
    summarise(live, normals)


if __name__ == "__main__":
    main()

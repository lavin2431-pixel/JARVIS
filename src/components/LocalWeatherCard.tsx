import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Sun,
  Moon,
  CloudSun,
  CloudMoon,
  Cloud,
  CloudRain,
  CloudLightning,
  Snowflake,
  LocateFixed,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';

interface WeatherState {
  tempC: number | null;
  feelsLikeC?: number;
  conditionCode: number;
  conditionLabel: string;
  isDay: boolean;
  humidity?: number;
  windKmh?: number;
  source: 'gps' | 'ip' | 'cache' | 'locating';
  loading: boolean;
}

const WEATHER_CACHE_KEY = 'jarvis_weather_cache_private_v2';
const LEGACY_WEATHER_CACHE_KEY = 'jarvis_weather_cache_v1';

function describeWmoCode(code: number): string {
  if (code === 0) return 'CLEAR SKY';
  if (code === 1) return 'MAINLY CLEAR';
  if (code === 2) return 'PARTLY CLOUDY';
  if (code === 3) return 'OVERCAST';
  if (code === 45 || code === 48) return 'FOG';
  if (code >= 51 && code <= 57) return 'DRIZZLE';
  if (code >= 61 && code <= 67) return 'RAIN';
  if (code >= 71 && code <= 77) return 'SNOW';
  if (code >= 80 && code <= 82) return 'SHOWERS';
  if (code >= 85 && code <= 86) return 'SNOW SHOWERS';
  if (code >= 95) return 'STORM';
  return 'AMBIENT';
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const LocalWeatherCard: React.FC = () => {
  const [weather, setWeather] = useState<WeatherState>(() => {
    try {
      // Purge any legacy cache entries that stored city labels or coordinates
      localStorage.removeItem(LEGACY_WEATHER_CACHE_KEY);
      const raw = localStorage.getItem(WEATHER_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.tempC === 'number') {
          return {
            tempC: parsed.tempC,
            feelsLikeC: parsed.feelsLikeC,
            conditionCode: parsed.conditionCode ?? 2,
            conditionLabel: parsed.conditionLabel || 'AMBIENT',
            isDay: parsed.isDay !== false,
            humidity: parsed.humidity,
            windKmh: parsed.windKmh,
            source: 'cache',
            loading: true,
          };
        }
      }
    } catch {}
    return {
      tempC: null,
      conditionCode: 2,
      conditionLabel: 'CALIBRATING',
      isDay: true,
      source: 'locating',
      loading: true,
    };
  });

  const lastFetchedCoordsRef = useRef<{ lat: number; lon: number; ts: number } | null>(null);
  const isFetchingRef = useRef(false);

  const applyWeatherUpdate = useCallback((next: Omit<WeatherState, 'loading'>) => {
    const sanitizedState: WeatherState = {
      tempC: next.tempC,
      feelsLikeC: next.feelsLikeC,
      conditionCode: next.conditionCode,
      conditionLabel: next.conditionLabel,
      isDay: next.isDay,
      humidity: next.humidity,
      windKmh: next.windKmh,
      source: next.source,
      loading: false,
    };
    setWeather(sanitizedState);
    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(sanitizedState));
    } catch {}
  }, []);

  const fetchByCoords = useCallback(
    async (lat: number, lon: number, source: 'gps' | 'ip' = 'gps') => {
      lastFetchedCoordsRef.current = { lat, lon, ts: Date.now() };

      const apiRes = await safeFetchJson<{
        success?: boolean;
        tempC?: number;
        feelsLikeC?: number;
        conditionCode?: number;
        conditionLabel?: string;
        isDay?: boolean;
        humidity?: number;
        windKmh?: number;
      }>(`/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);

      if (apiRes.ok && apiRes.data?.success && typeof apiRes.data.tempC === 'number') {
        applyWeatherUpdate({
          tempC: apiRes.data.tempC,
          feelsLikeC: apiRes.data.feelsLikeC,
          conditionCode: apiRes.data.conditionCode ?? 2,
          conditionLabel:
            apiRes.data.conditionLabel || describeWmoCode(apiRes.data.conditionCode ?? 2),
          isDay: apiRes.data.isDay !== false,
          humidity: apiRes.data.humidity,
          windKmh: apiRes.data.windKmh,
          source,
        });
        return true;
      }

      // Direct client fallback to Open-Meteo (no city geocoding requested or displayed)
      const wxRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m&timezone=auto`
      );
      if (wxRes.ok) {
        const wx = await wxRes.json();
        const cur = wx?.current || {};
        const code = Number(cur.weather_code ?? 2);
        applyWeatherUpdate({
          tempC: Math.round(Number(cur.temperature_2m ?? 22)),
          feelsLikeC: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m ?? 22)),
          conditionCode: code,
          conditionLabel: describeWmoCode(code),
          isDay: Number(cur.is_day ?? 1) === 1,
          humidity: Number(cur.relative_humidity_2m ?? 0),
          windKmh: Math.round(Number(cur.wind_speed_10m ?? 0)),
          source,
        });
        return true;
      }
      return false;
    },
    [applyWeatherUpdate]
  );

  const fetchByIpFallback = useCallback(async () => {
    const serverIpWeather = await safeFetchJson<{
      success?: boolean;
      tempC?: number;
      feelsLikeC?: number;
      conditionCode?: number;
      conditionLabel?: string;
      isDay?: boolean;
      humidity?: number;
      windKmh?: number;
    }>('/api/weather');

    if (
      serverIpWeather.ok &&
      serverIpWeather.data?.success &&
      typeof serverIpWeather.data.tempC === 'number'
    ) {
      applyWeatherUpdate({
        tempC: serverIpWeather.data.tempC,
        feelsLikeC: serverIpWeather.data.feelsLikeC,
        conditionCode: serverIpWeather.data.conditionCode ?? 2,
        conditionLabel:
          serverIpWeather.data.conditionLabel ||
          describeWmoCode(serverIpWeather.data.conditionCode ?? 2),
        isDay: serverIpWeather.data.isDay !== false,
        humidity: serverIpWeather.data.humidity,
        windKmh: serverIpWeather.data.windKmh,
        source: 'ip',
      });
      return true;
    }

    const providers = ['https://ipwho.is/', 'https://get.geojs.io/v1/ip/geo.json'];
    for (const url of providers) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const g = await res.json();
        if (g?.success === false) continue;
        const lat = Number(g.latitude);
        const lon = Number(g.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const ok = await fetchByCoords(lat, lon, 'ip');
          if (ok) return true;
        }
      } catch {}
    }
    return false;
  }, [applyWeatherUpdate, fetchByCoords]);

  const syncCurrentLocationWeather = useCallback(
    async (highAccuracy = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      setWeather((prev) => ({ ...prev, loading: true }));

      try {
        let gpsResolved = false;

        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          try {
            const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
              navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: highAccuracy,
                timeout: highAccuracy ? 9000 : 6500,
                maximumAge: highAccuracy ? 0 : 180000,
              });
            });
            gpsResolved = await fetchByCoords(pos.coords.latitude, pos.coords.longitude, 'gps');
          } catch {
            // Browser GPS denied/blocked/timed out; fall through to IP geolocation
          }
        }

        if (!gpsResolved) {
          await fetchByIpFallback();
        }
      } finally {
        isFetchingRef.current = false;
        setWeather((prev) => (prev.loading ? { ...prev, loading: false } : prev));
      }
    },
    [fetchByCoords, fetchByIpFallback]
  );

  useEffect(() => {
    syncCurrentLocationWeather(false);

    const interval = window.setInterval(() => {
      syncCurrentLocationWeather(false);
    }, 600000);

    let watchId: number | null = null;
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            const lat = pos.coords.latitude;
            const lon = pos.coords.longitude;
            const last = lastFetchedCoordsRef.current;
            const movedEnough = !last || haversineKm(last.lat, last.lon, lat, lon) >= 1.5;
            const staleEnough = !last || Date.now() - last.ts > 180000;
            if (movedEnough && staleEnough) {
              fetchByCoords(lat, lon, 'gps').catch(() => {});
            }
          },
          () => {},
          { enableHighAccuracy: false, maximumAge: 180000, timeout: 10000 }
        );
      } catch {}
    }

    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (permStatus?.state === 'granted') {
        syncCurrentLocationWeather(true);
      }
    };
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          permStatus = status;
          status.addEventListener?.('change', handlePermChange);
        })
        .catch(() => {});
    }

    return () => {
      window.clearInterval(interval);
      if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (permStatus) {
        permStatus.removeEventListener?.('change', handlePermChange);
      }
    };
  }, [syncCurrentLocationWeather, fetchByCoords]);

  const renderWeatherIcon = () => {
    const code = weather.conditionCode;
    const cls = 'w-7 h-7 sm:w-10 sm:h-10 xl:w-12 xl:h-12 text-[#FFB000] drop-shadow-[0_0_16px_rgba(255,176,0,0.65)]';
    if (code === 0) {
      return weather.isDay ? (
        <Sun className={cls} strokeWidth={1.6} />
      ) : (
        <Moon className={cls} strokeWidth={1.6} />
      );
    }
    if (code <= 2) {
      return weather.isDay ? (
        <CloudSun className={cls} strokeWidth={1.6} />
      ) : (
        <CloudMoon className={cls} strokeWidth={1.6} />
      );
    }
    if (code <= 48) return <Cloud className={cls} strokeWidth={1.6} />;
    if (code >= 95) return <CloudLightning className={cls} strokeWidth={1.6} />;
    if (code >= 71 && code <= 77) return <Snowflake className={cls} strokeWidth={1.6} />;
    return <CloudRain className={cls} strokeWidth={1.6} />;
  };

  return (
    <section className="hud-glass-card glass-sheen rounded-2xl p-2.5 sm:p-3 xl:p-4 shrink-0 overflow-hidden flex flex-col justify-between">
      <div className="holo-scan-beam" />
      <div className="flex items-center justify-between mb-1 sm:mb-2 relative z-10">
        <h2 className="text-xs sm:text-sm font-bold tracking-wide text-[#F5F2EB] truncate">
          Local Weather
        </h2>
        <button
          type="button"
          onClick={() => {
            audioManager.playHudChirp('click');
            syncCurrentLocationWeather(true);
          }}
          className="text-[#9CA3AF] hover:text-[#FFD54F] transition-colors p-0.5 sm:p-1 rounded-lg hover:bg-[#FFB000]/10 cursor-pointer flex items-center gap-1 shrink-0"
          title="Refresh local weather (city hidden for privacy)"
        >
          {weather.loading ? (
            <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin text-[#FFB000]" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFB000]" />
          )}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 sm:gap-3 py-0.5 relative z-10">
        <div className="radar-sweep-ring hud-glass-tile rounded-full p-1.5 sm:p-2 animate-float-3d flex items-center justify-center shrink-0">
          {renderWeatherIcon()}
        </div>

        <div className="text-right min-w-0">
          <div className="font-bold text-xl sm:text-3xl xl:text-[38px] leading-none text-[#F5F2EB] tabular-nums tracking-tight">
            {weather.tempC !== null ? `${weather.tempC}°C` : '--°C'}
          </div>
          <div className="mt-1 text-[10px] sm:text-xs text-[#9CA3AF] inline-flex items-center justify-end gap-1 max-w-full">
            <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#FFB000] shrink-0" />
            <span className="truncate">Area: <span className="text-[#FFD54F] font-medium">Private Local</span></span>
          </div>
          <div className="mt-0.5 text-[10px] sm:text-[11px] text-[#9CA3AF]/90 truncate capitalize">
            {weather.conditionLabel.toLowerCase()}
            {typeof weather.humidity === 'number' && weather.humidity > 0
              ? ` · ${weather.humidity}%`
              : ''}
            {typeof weather.windKmh === 'number' && weather.windKmh > 0
              ? ` · ${weather.windKmh} km/h`
              : ''}
          </div>
        </div>
      </div>
    </section>
  );
};

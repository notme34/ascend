import type { FetchLike } from './open-library';
export interface WeatherHour {
  time: string;
  temperatureC?: number;
  precipitationProbability?: number;
  precipitationMm?: number;
  windSpeedKmh?: number;
  weatherCode?: number;
}
/** Forecast lookup uses only caller-supplied coordinates. The core never obtains or stores device coordinates. */
export class OpenMeteoClient {
  constructor(private readonly fetcher: FetchLike) {}
  async forecast(latitude: number, longitude: number, forecastDays = 2): Promise<WeatherHour[]> {
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        !Number.isInteger(forecastDays) || forecastDays < 1 || forecastDays > 7) {
      throw new Error('Invalid forecast request');
    }
    const queryPairs: Array<[string, string]> = [
      ['latitude', String(latitude)], ['longitude', String(longitude)], ['timezone', 'auto'],
      ['forecast_days', String(forecastDays)],
      ['hourly', 'temperature_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code'],
    ];
    const params = queryPairs.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
    const response = await this.fetcher(`https://api.open-meteo.com/v1/forecast?${params}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Weather provider returned ${response.status}`);
    const data = await response.json() as {
      hourly?: {
        time?: string[]; temperature_2m?: number[]; precipitation_probability?: number[];
        precipitation?: number[]; wind_speed_10m?: number[]; weather_code?: number[];
      };
    };
    const h = data.hourly;
    if (!h?.time) throw new Error('Weather provider returned an incomplete response');
    return h.time.map((time, i) => ({
      time,
      temperatureC: h.temperature_2m?.[i],
      precipitationProbability: h.precipitation_probability?.[i],
      precipitationMm: h.precipitation?.[i],
      windSpeedKmh: h.wind_speed_10m?.[i],
      weatherCode: h.weather_code?.[i],
    }));
  }
}

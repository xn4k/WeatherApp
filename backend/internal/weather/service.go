package weather

import (
	"context"
	"errors"
	"math"
	"sort"
	"sync"
	"time"
)

type cacheEntry struct {
	forecast  Forecast
	expiresAt time.Time
}

type Service struct {
	provider Provider
	now      func() time.Time
	mu       sync.RWMutex
	cache    map[Coordinates]cacheEntry
}

func NewService(provider Provider) *Service {
	return &Service{
		provider: provider,
		now:      time.Now,
		cache:    make(map[Coordinates]cacheEntry),
	}
}

func (s *Service) Get(ctx context.Context, location string, coordinates Coordinates) (Forecast, error) {
	s.mu.RLock()
	cached, ok := s.cache[coordinates]
	s.mu.RUnlock()
	cached.forecast.Location = location
	if ok && s.now().Before(cached.expiresAt) {
		return cached.forecast, nil
	}

	models, timezone, err := s.provider.Forecast(ctx, coordinates)
	if err != nil {
		if ok && s.now().Before(cached.expiresAt.Add(50*time.Minute)) {
			cached.forecast.Stale = true
			return cached.forecast, nil
		}
		return Forecast{}, err
	}
	if len(models) == 0 {
		return Forecast{}, errors.New("weather provider returned no models")
	}

	result := Forecast{
		Location:    location,
		Coordinates: coordinates,
		Timezone:    timezone,
		UpdatedAt:   s.now().UTC(),
		Current:     models[0].Current,
		Models:      models,
		Daily:       consensusDays(models),
		Summaries:   summaries(models),
	}
	result.Consensus = consensus(result.Summaries)

	s.mu.Lock()
	s.cache[coordinates] = cacheEntry{forecast: result, expiresAt: s.now().Add(10 * time.Minute)}
	s.mu.Unlock()
	return result, nil
}

func summaries(models []ModelForecast) []ModelSummary {
	result := make([]ModelSummary, 0, len(models))
	for _, model := range models {
		if len(model.Daily) == 0 {
			continue
		}
		today := model.Daily[0]
		if today.TemperatureMax == nil || today.TemperatureMin == nil {
			continue
		}
		var rain []float64
		for _, point := range model.Hourly {
			if len(point.Time) < 13 || len(model.Current.Time) < 13 || point.Time[:13] < model.Current.Time[:13] {
				continue
			}
			if point.PrecipitationProbability == nil {
				break
			}
			rain = append(rain, *point.PrecipitationProbability)
			if len(rain) == 6 {
				break
			}
		}
		var six *float64
		if len(rain) == 6 {
			six = optionalMedian(rain)
		}
		result = append(result, ModelSummary{
			ID: model.ID, Label: model.Label,
			TodayMax:        *today.TemperatureMax,
			TodayMin:        *today.TemperatureMin,
			NextSixHourRain: six,
		})
	}
	return result
}

func consensus(items []ModelSummary) Consensus {
	var maxes, mins, rain []float64
	for _, item := range items {
		maxes = append(maxes, item.TodayMax)
		mins = append(mins, item.TodayMin)
		if item.NextSixHourRain != nil {
			rain = append(rain, *item.NextSixHourRain)
		}
	}
	spread := rangeOf(maxes)
	agreement := "hoch"
	if spread > 4 {
		agreement = "niedrig"
	} else if spread > 2 {
		agreement = "mittel"
	}
	return Consensus{
		TodayMax: median(maxes), TodayMin: median(mins), MaxSpread: round1(spread),
		Agreement: agreement, RainProbability: optionalMedian(rain),
	}
}

func consensusDays(models []ModelForecast) []DailyPoint {
	grouped := map[string][]DailyPoint{}
	var dates []string
	for _, model := range models {
		for _, point := range model.Daily {
			if _, ok := grouped[point.Date]; !ok {
				dates = append(dates, point.Date)
			}
			grouped[point.Date] = append(grouped[point.Date], point)
		}
	}
	sort.Strings(dates)
	result := make([]DailyPoint, 0, len(dates))
	for _, date := range dates {
		var maxes, mins, rainProb, rain, winds, gusts []float64
		var codes []int
		sample := grouped[date][0]
		for _, point := range grouped[date] {
			if point.TemperatureMax != nil {
				maxes = append(maxes, *point.TemperatureMax)
			}
			if point.TemperatureMin != nil {
				mins = append(mins, *point.TemperatureMin)
			}
			if point.PrecipitationProbability != nil {
				rainProb = append(rainProb, *point.PrecipitationProbability)
			}
			if point.Precipitation != nil {
				rain = append(rain, *point.Precipitation)
			}
			if point.WindSpeedMax != nil {
				winds = append(winds, *point.WindSpeedMax)
			}
			if point.WindGustsMax != nil {
				gusts = append(gusts, *point.WindGustsMax)
			}
			if point.WeatherCode != nil {
				codes = append(codes, *point.WeatherCode)
			}
		}

		sample.TemperatureMax = optionalMedian(maxes)
		sample.TemperatureMin = optionalMedian(mins)
		sample.PrecipitationProbability = optionalMedian(rainProb)
		sample.Precipitation = optionalMedian(rain)
		sample.WindSpeedMax = optionalMedian(winds)
		sample.WindGustsMax = optionalMedian(gusts)
		if len(codes) > 0 {
			code := mode(codes)
			sample.WeatherCode = &code
		}
		result = append(result, sample)
	}
	return result
}

func optionalMedian(values []float64) *float64 {
	if len(values) == 0 {
		return nil
	}
	result := median(values)
	return &result
}

func median(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	copyValues := append([]float64(nil), values...)
	sort.Float64s(copyValues)
	middle := len(copyValues) / 2
	if len(copyValues)%2 == 0 {
		return round1((copyValues[middle-1] + copyValues[middle]) / 2)
	}
	return round1(copyValues[middle])
}

func rangeOf(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	minValue, maxValue := values[0], values[0]
	for _, value := range values[1:] {
		if value < minValue {
			minValue = value
		}
		if value > maxValue {
			maxValue = value
		}
	}
	return maxValue - minValue
}

func mode(values []int) int {
	counts := make(map[int]int)
	selected, best := 0, 0
	for _, value := range values {
		counts[value]++
		if counts[value] > best {
			selected, best = value, counts[value]
		}
	}
	return selected
}

func round1(value float64) float64 {
	return math.Round(value*10) / 10
}

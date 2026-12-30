package weather

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestMedian(t *testing.T) {
	if got := median([]float64{27.2, 24.8, 25.9}); got != 25.9 {
		t.Fatalf("median() = %v, want 25.9", got)
	}
	if got := median([]float64{1, 3, 5, 7}); got != 4 {
		t.Fatalf("median() = %v, want 4", got)
	}
}

func TestConsensusAgreement(t *testing.T) {
	got := consensus([]ModelSummary{{TodayMax: 24}, {TodayMax: 25.5}, {TodayMax: 25}})
	if got.Agreement != "hoch" || got.MaxSpread != 1.5 {
		t.Fatalf("consensus() = %#v", got)
	}
}

func TestRainStartsAtCurrentHour(t *testing.T) {
	model := ModelForecast{Current: Current{Time: "2026-07-14T12:45"}, Daily: []DailyPoint{{}}}
	for i := 0; i < 24; i++ {
		model.Hourly = append(model.Hourly, HourlyPoint{Time: fmt.Sprintf("2026-07-14T%02d:00", i), PrecipitationProbability: float64(i)})
	}
	if got := summaries([]ModelForecast{model})[0].NextSixHourRain; got != 14.5 {
		t.Fatal(got)
	}
}

type failingProvider struct{}

func (failingProvider) Forecast(context.Context, Coordinates) ([]ModelForecast, string, error) {
	return nil, "", errors.New("offline")
}
func TestStaleLimitAndLocation(t *testing.T) {
	s := NewService(failingProvider{})
	coords := Coordinates{}
	now := time.Now()
	s.now = func() time.Time { return now }
	s.cache[coords] = cacheEntry{forecast: Forecast{Location: "old"}, expiresAt: now}
	result, err := s.Get(context.Background(), "new", coords)
	if err != nil || !result.Stale || result.Location != "new" {
		t.Fatal(result, err)
	}
	now = now.Add(51 * time.Minute)
	if _, err = s.Get(context.Background(), "new", coords); err == nil {
		t.Fatal("expired forecast returned")
	}
}

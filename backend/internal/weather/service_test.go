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
	zero := 0.0
	model := ModelForecast{Current: Current{Time: "2026-07-14T12:45"}, Daily: []DailyPoint{{TemperatureMax: &zero, TemperatureMin: &zero}}}
	for i := 0; i < 24; i++ {
		value := float64(i)
		model.Hourly = append(model.Hourly, HourlyPoint{Time: fmt.Sprintf("2026-07-14T%02d:00", i), PrecipitationProbability: &value})
	}
	if got := summaries([]ModelForecast{model})[0].NextSixHourRain; got == nil || *got != 14.5 {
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

func TestMissingDailyValues(t *testing.T) {
	zero, four := 0.0, 4.0
	days := consensusDays([]ModelForecast{
		{Daily: []DailyPoint{{Date: "01"}, {Date: "03", Precipitation: &zero}}},
		{Daily: []DailyPoint{{Date: "01", Precipitation: &four}, {Date: "02"}}},
	})
	if len(days) != 3 || *days[0].Precipitation != 4 || days[1].Precipitation != nil || *days[2].Precipitation != 0 || days[0].WeatherCode != nil {
		t.Fatal(days)
	}
}

func TestIndependentRainDistribution(t *testing.T) {
	fusion := fuseEnsembles([]EnsembleModel{{Daily: []EnsembleDay{
		{Date: "01", TemperatureMembers: []float64{1, 2}},
		{Date: "02", TemperatureMembers: []float64{1, 2}, PrecipitationMembers: []float64{0}},
	}}})
	if fusion.Daily[0].PrecipitationP50 != nil || fusion.Daily[0].RainProbability1mm != nil ||
		*fusion.Daily[1].RainProbability1mm != 0 || fusion.Daily[1].MemberCount != 2 {
		t.Fatal(fusion)
	}
}

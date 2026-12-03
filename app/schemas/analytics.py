from pydantic import BaseModel


class HeatmapDay(BaseModel):
    """Single day cell for the 12-week Bklit-style activity heatmap."""

    date: str
    count: int
    level: int


class WeeklyBar(BaseModel):
    """Daily bar entry for the 7-day completion chart."""

    label: str
    date: str
    completed: int


class AnalyticsResponse(BaseModel):
    """1:1 analytics summary for the DropDate Progress dashboard."""

    done_today: int
    total_tasks_completed: int
    current_streak_days: int
    upcoming_events_count: int
    active_kill_switches_count: int
    heatmap: list[HeatmapDay]
    weekly_bars: list[WeeklyBar]

from pydantic import BaseModel, Field


class HeatmapDay(BaseModel):
    """Single day cell for the 12-week Bklit-style activity heatmap."""

    date: str
    count: int
    missed: int = 0
    level: int


class WeeklyBar(BaseModel):
    """Daily bar entry for the 7-day completion chart."""

    label: str
    date: str
    completed: int
    missed: int = 0


class AnalyticsResponse(BaseModel):
    """1:1 analytics summary for the Before48 Progress dashboard."""

    done_today: int
    total_tasks_completed: int
    current_streak_days: int
    upcoming_events_count: int
    active_kill_switches_count: int
    missed_this_week: int = 0
    weekly_completion_rate: int = 100
    missed_task_reasons: dict[str, str] = Field(default_factory=dict)
    heatmap: list[HeatmapDay]
    weekly_bars: list[WeeklyBar]

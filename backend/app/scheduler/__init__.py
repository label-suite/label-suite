"""The daily scheduler: shared infrastructure that triggers registered jobs once a day.

``jobs`` holds the ``DailyJob`` registration record and ``build_beat_schedule``;
``beat`` the Celery beat scheduler class; ``observability`` the fixed-field log lines
for daily jobs; ``tasks`` the demonstration job ``daily_heartbeat``. The list of daily
jobs lives in the worker's assembly point, ``app.worker``, never here. This package
never imports ``app.modules`` (contract "Scheduler entry does not import modules").
"""

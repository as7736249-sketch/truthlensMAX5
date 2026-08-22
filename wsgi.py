"""Production WSGI entry point.

    gunicorn wsgi:app --bind 0.0.0.0:$PORT --workers 2 --timeout 120

The app factory creates all tables and auto-seeds an empty database at
import time, so a plain `gunicorn wsgi:app` is a complete cold start —
exactly what Render / Railway / any Gunicorn host runs.
"""
from app import create_app

app = create_app()

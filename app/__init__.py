import importlib.util
import os
import time
from datetime import datetime
from pathlib import Path

from flask import Flask, render_template
from sqlalchemy.exc import IntegrityError

from .extensions import db, login_manager


def _ensure_seeded(app):
    """Idempotent bootstrap: if the database is empty, seed the admin/demo
    users and the local job postings automatically.

    This is what makes the app survive hosts whose filesystem is reset on
    every restart/redeploy (free tiers of Render, Railway, …): instead of
    booting into a broken empty app, it recreates tables and re-seeds on
    cold start. No-op when any data already exists.
    """
    from .models import JobPosting, User
    try:
        if User.query.count() or JobPosting.query.count():
            return
        seed_path = Path(app.root_path).parent / "seed.py"
        if not seed_path.exists():
            app.logger.warning("Auto-seed skipped: seed.py not found")
            return
        spec = importlib.util.spec_from_file_location("truthlens_seed", seed_path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        try:
            mod.seed(app)
        except IntegrityError:
            # Multi-worker cold start (e.g. `gunicorn --workers 2` on a fresh
            # database): another process seeded the same empty DB between our
            # count check and our commit. Not an error — just confirm and move on.
            db.session.rollback()
            time.sleep(0.3)
            if not (User.query.count() or JobPosting.query.count()):
                raise
            app.logger.info("Auto-seed raced another worker — DB already seeded.")
        else:
            app.logger.info("Empty database detected — auto-seeded demo users + jobs.")
    except Exception:
        app.logger.exception("Auto-seed failed (app keeps running)")


def create_app():
    app = Flask(__name__, instance_relative_config=True)

    # ------------------------------------------------------------------ config
    app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "dev-secret-change-me")
    app.config["SQLALCHEMY_DATABASE_URI"] = (
        os.getenv("DATABASE_URL")
        or "sqlite:///" + os.path.join(app.instance_path, "truthlens.db")
    )
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    app.config["MAX_CONTENT_LENGTH"] = 256 * 1024 * 1024  # 256 MB uploads (videos are big)
    app.config["UPLOAD_FOLDER"] = os.path.join(app.instance_path, "uploads")
    app.config["EXPORT_FOLDER"] = os.path.join(app.instance_path, "exports")

    # Optional integrations
    app.config["ANTHROPIC_API_KEY"] = os.getenv("ANTHROPIC_API_KEY", "")
    app.config["CLAUDE_MODEL"] = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5")
    app.config["ADZUNA_APP_ID"] = os.getenv("ADZUNA_APP_ID", "")
    app.config["ADZUNA_APP_KEY"] = os.getenv("ADZUNA_APP_KEY", "")
    app.config["ADZUNA_COUNTRY"] = os.getenv("ADZUNA_COUNTRY", "in")

    for folder in (app.instance_path, app.config["UPLOAD_FOLDER"],
                   app.config["EXPORT_FOLDER"]):
        os.makedirs(folder, exist_ok=True)

    db.init_app(app)
    login_manager.init_app(app)

    # -------------------------------------------------------------- blueprints
    from .auth.routes import auth_bp
    from .main.routes import main_bp
    from .api.routes import api_bp
    from .admin.routes import admin_bp

    app.register_blueprint(auth_bp)
    app.register_blueprint(main_bp)
    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(admin_bp, url_prefix="/admin")

    with app.app_context():
        from . import models  # noqa: F401  (register models)
        db.create_all()
        _ensure_seeded(app)

    # ------------------------------------------------------------------ extras
    @app.context_processor
    def inject_globals():
        return {"year": datetime.now().year}

    @app.template_filter("dt")
    def fmt_dt(value, fmt="%d %b %Y"):
        return value.strftime(fmt) if value else ""

    @app.errorhandler(404)
    def not_found(e):
        return render_template("errors/404.html"), 404

    @app.errorhandler(500)
    def server_error(e):
        return render_template("errors/500.html"), 500

    @app.errorhandler(413)
    def too_large(e):
        return {"ok": False, "error": "File too large (max 64 MB)."}, 413

    @app.cli.command("seed")
    def seed_command():
        """Seed the database (jobs, demo users)."""
        from seed import seed
        seed(app)

    return app

import functools
import smtplib
from email.mime.text import MIMEText

from flask import (Blueprint, abort, current_app, flash, redirect,
                   render_template, request, url_for)
from flask_login import current_user, login_required
from sqlalchemy import func

from ..extensions import db
from ..models import Analysis, ChatMessage, JobPosting, User

admin_bp = Blueprint("admin", __name__)


def admin_required(view):
    @functools.wraps(view)
    @login_required
    def wrapped(*args, **kwargs):
        if not current_user.is_admin:
            abort(403)
        return view(*args, **kwargs)
    return wrapped


@admin_bp.route("/")
@admin_required
def panel():
    by_kind = dict(
        db.session.query(Analysis.kind, func.count(Analysis.id))
        .group_by(Analysis.kind).all())
    stats = {
        "users": User.query.count(),
        "analyses": Analysis.query.count(),
        "jobs": JobPosting.query.filter_by(active=True).count(),
        "chats": ChatMessage.query.count(),
        "by_kind": by_kind,
    }
    jobs = JobPosting.query.order_by(JobPosting.posted_at.desc()).all()
    users = User.query.order_by(User.created_at.desc()).limit(10).all()
    return render_template("admin/panel.html", stats=stats, jobs=jobs, users=users)


@admin_bp.route("/jobs/add", methods=["POST"])
@admin_required
def add_job():
    job = JobPosting(
        title=request.form.get("title", "").strip(),
        company=request.form.get("company", "").strip(),
        location=request.form.get("location", "").strip() or "Remote",
        field=request.form.get("field", "").strip(),
        skills=request.form.get("skills", "").strip(),
        salary=request.form.get("salary", "").strip(),
        url=request.form.get("url", "").strip() or "#",
        description=request.form.get("description", "").strip(),
        source="admin",
    )
    if not job.title or not job.company or not job.field:
        flash("Title, company and field are required.", "error")
        return redirect(url_for("admin.panel"))
    db.session.add(job)
    db.session.commit()
    flash(f"Job “{job.title}” posted.", "success")
    if request.form.get("send_alerts"):
        _send_alerts(job, current_app)
    return redirect(url_for("admin.panel"))


@admin_bp.route("/jobs/<int:job_id>/toggle", methods=["POST"])
@admin_required
def toggle_job(job_id):
    job = JobPosting.query.get_or_404(job_id)
    job.active = not job.active
    db.session.commit()
    flash(f"“{job.title}” {'activated' if job.active else 'deactivated'}.", "info")
    return redirect(url_for("admin.panel"))


@admin_bp.route("/jobs/<int:job_id>/delete", methods=["POST"])
@admin_required
def delete_job(job_id):
    job = JobPosting.query.get_or_404(job_id)
    db.session.delete(job)
    db.session.commit()
    flash("Job deleted.", "info")
    return redirect(url_for("admin.panel"))


def _send_alerts(job, app):
    """Email alert for a new posting. No-op until SMTP_* env vars are set."""
    import os
    host, user = os.getenv("SMTP_HOST"), os.getenv("SMTP_USER")
    if not host or not user:
        return
    try:
        users = User.query.all()
        msg = MIMEText(
            f"New {job.field} job on TruthLens AI:\n\n{job.title} at {job.company} "
            f"({job.location})\n{job.url}\n\n— TruthLens AI job alerts")
        msg["Subject"] = f"New match: {job.title} at {job.company}"
        msg["From"] = os.getenv("ALERT_FROM", "no-reply@truthlens.ai")
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as smtp:
            smtp.starttls()
            smtp.login(user, os.getenv("SMTP_PASS", ""))
            for u in users[:200]:
                msg["To"] = u.email
                smtp.send_message(msg)
    except Exception:
        app.logger.warning("Job alert email failed", exc_info=True)

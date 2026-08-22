"""Seed TruthLens AI with an admin, a demo user, and realistic job postings.

Usage:  python seed.py        (or: flask --app run.py seed)
"""
from datetime import datetime, timedelta
import random

from app import create_app
from app.extensions import db
from app.models import JobPosting, User

JOBS = [
    # Software Engineering
    ("Python Backend Developer", "TechNova Solutions", "Software Engineering", "Ludhiana, Punjab", "python, flask, mysql, rest, api, docker, git", "₹4–7 LPA"),
    ("Full-Stack Developer (MERN)", "PixelForge Labs", "Software Engineering", "Remote", "javascript, react, node.js, mongodb, html, css, git", "₹6–11 LPA"),
    ("Java Developer – Fresher", "Infosom IT Park", "Software Engineering", "Chandigarh", "java, spring, sql, oop, data structures", "₹3.5–5 LPA"),
    ("Mobile App Developer (Flutter)", "BrightStack", "Software Engineering", "Mohali", "flutter, dart, firebase, api, git", "₹5–8 LPA"),
    # Data Science & AI
    ("Junior Data Analyst", "InsightGrid Analytics", "Data Science & AI", "Ludhiana, Punjab", "python, pandas, sql, excel, data visualization", "₹4–6 LPA"),
    ("Machine Learning Intern", "NeuralWorks AI", "Data Science & AI", "Remote", "python, machine learning, scikit-learn, numpy, statistics", "₹25k/mo stipend"),
    ("Computer Vision Engineer", "Visionary Systems", "Data Science & AI", "Bengaluru", "python, opencv, deep learning, pytorch, computer vision", "₹9–15 LPA"),
    ("Data Scientist – NLP", "LinguaTech", "Data Science & AI", "Gurugram", "python, nlp, transformers, llm, tensorflow, sql", "₹12–18 LPA"),
    # Cloud & DevOps
    ("DevOps Engineer", "CloudKraft", "Cloud & DevOps", "Noida", "aws, docker, kubernetes, ci/cd, jenkins, linux, terraform", "₹8–13 LPA"),
    ("AWS Cloud Support Associate", "SkyServe", "Cloud & DevOps", "Remote", "aws, linux, networking, ec2, s3, monitoring", "₹4.5–7 LPA"),
    # Cybersecurity
    ("Security Analyst (SOC)", "ShieldCore", "Cybersecurity", "Pune", "siem, incident response, security, networking, soc", "₹5–8 LPA"),
    ("Ethical Hacker – Junior", "PenTest Wizards", "Cybersecurity", "Remote", "penetration testing, kali, burp suite, owasp, vulnerability", "₹6–9 LPA"),
    # Product
    ("Associate Product Manager", "Zylo Products", "Product Management", "Bengaluru", "product management, agile, jira, user research, analytics, sql", "₹10–16 LPA"),
    ("Business Analyst", "ConsultEdge", "Business & Data Analytics", "Ludhiana, Punjab", "excel, sql, requirements gathering, reporting, dashboards, analytics", "₹4.5–7 LPA"),
    # Design
    ("UI/UX Designer", "DesignDen Studio", "UI/UX Design", "Mohali", "figma, wireframing, prototyping, ui design, ux design", "₹4–8 LPA"),
    ("Graphic & Brand Designer", "Inkwell Media", "UI/UX Design", "Ludhiana, Punjab", "photoshop, illustrator, typography, branding, figma", "₹3–5 LPA"),
    # Marketing
    ("Digital Marketing Executive", "GrowthMint", "Digital Marketing", "Ludhiana, Punjab", "seo, google ads, social media, content marketing, analytics", "₹3–5 LPA"),
    ("SEO Specialist", "RankRise", "Digital Marketing", "Remote", "seo, sem, google analytics, content marketing, copywriting", "₹4–6.5 LPA"),
    # Finance
    ("Accounts Executive", "Punjab Agro Corp", "Finance & Accounting", "Ludhiana, Punjab", "accounting, tally, gst, excel, reconciliation", "₹2.8–4 LPA"),
    ("Financial Analyst", "VedaCap Advisors", "Finance & Accounting", "Mumbai", "financial modeling, valuation, excel, financial analysis", "₹7–12 LPA"),
    # Mechanical & core
    ("Design Engineer (CAD)", "PrecisionParts Ltd", "Mechanical & Core Engineering", "Ludhiana, Punjab", "autocad, solidworks, gd&t, manufacturing, catia", "₹3.5–6 LPA"),
    ("Maintenance Engineer", "Kasturi Mills", "Mechanical & Core Engineering", "Ludhiana, Punjab", "maintenance, plc, mechanical, lean, quality", "₹3.2–5 LPA"),
    ("Embedded Systems Engineer", "CircuitBay", "Mechanical & Core Engineering", "Noida", "embedded, iot, c++, matlab, electronics", "₹5–9 LPA"),
    # HR & Ops
    ("HR Recruiter", "TalentBridge", "HR & Operations", "Ludhiana, Punjab", "recruitment, talent acquisition, sourcing, onboarding", "₹3–4.5 LPA"),
    ("Operations Executive", "SwiftLogix", "HR & Operations", "Delhi NCR", "operations, vendor management, process improvement, excel", "₹3.5–5.5 LPA"),
    # Teaching & EdTech
    ("Math Tutor (Online)", "LearnLoop EdTech", "Teaching & EdTech", "Remote", "teaching, mathematics, tutoring, curriculum, public speaking", "₹400/hr"),
    ("Instructional Designer", "SkillSprout", "Teaching & EdTech", "Remote", "e-learning, content development, lms, curriculum, assessment", "₹5–8 LPA"),
]

URLS = [
    "https://in.indeed.com", "https://www.naukri.com", "https://www.linkedin.com/jobs",
    "https://www.foundit.in", "https://www.internshala.com",
]


def seed(app=None):
    app = app or create_app()
    with app.app_context():
        if not User.query.filter_by(email="admin@truthlens.ai").first():
            admin = User(name="Admin", email="admin@truthlens.ai", is_admin=True)
            admin.set_password("Admin@12345")
            db.session.add(admin)
        if not User.query.filter_by(email="demo@truthlens.ai").first():
            demo = User(name="Demo User", email="demo@truthlens.ai")
            demo.set_password("Demo@12345")
            db.session.add(demo)

        if JobPosting.query.count() == 0:
            for i, (title, co, field, loc, skills, salary) in enumerate(JOBS):
                db.session.add(JobPosting(
                    title=title, company=co, field=field, location=loc,
                    skills=skills, salary=salary,
                    url=f"{URLS[i % len(URLS)]}",
                    source="local",
                    posted_at=datetime.utcnow() - timedelta(days=random.randint(0, 18)),
                ))
        db.session.commit()
        print(f"✅ Seeded: {User.query.count()} users, {JobPosting.query.count()} jobs")
        print("   Admin login → admin@truthlens.ai / Admin@12345")
        print("   Demo login  → demo@truthlens.ai  / Demo@12345")


if __name__ == "__main__":
    seed()

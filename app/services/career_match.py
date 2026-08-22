"""Career & Job Recommender.

Extracts skills from resume text against a curated taxonomy, scores twelve
career fields, returns the top-3 best-fit fields (with fit %, matched skills
and recommended next skills), and ranks matching job postings from the local
jobs table (+ Adzuna live listings when API keys are configured)."""
import os
import re

FIELDS = {
    "Software Engineering": {
        "skills": ["python", "java", "javascript", "typescript", "c++", "c#", "go",
                   "react", "node", "node.js", "angular", "vue", "flask", "django",
                   "spring", "sql", "mysql", "postgresql", "mongodb", "git", "rest",
                   "api", "microservices", "data structures", "algorithms", "oop",
                   "html", "css", "redis", "graphql"],
        "edu": ["computer science", "b.tech", "b.e.", "mca", "bca", "software",
                "information technology", "cse", "it"],
        "blurb": "Building web, mobile & backend systems end to end.",
    },
    "Data Science & AI": {
        "skills": ["python", "machine learning", "deep learning", "pandas", "numpy",
                   "scikit-learn", "sklearn", "tensorflow", "pytorch", "keras", "nlp",
                   "computer vision", "statistics", "sql", "tableau", "power bi",
                   "data analysis", "data visualization", "matplotlib", "excel",
                   "regression", "classification", "llm", "transformers", "opencv"],
        "edu": ["statistics", "mathematics", "data science", "computer science",
                "economics", "physics", "m.tech"],
        "blurb": "Turning data into models, predictions & decisions.",
    },
    "Cloud & DevOps": {
        "skills": ["aws", "azure", "gcp", "docker", "kubernetes", "terraform",
                   "jenkins", "ci/cd", "linux", "bash", "ansible", "helm",
                   "monitoring", "prometheus", "grafana", "networking", "devops",
                   "serverless", "lambda", "ec2", "s3"],
        "edu": ["computer science", "information technology", "electronics"],
        "blurb": "Automating infrastructure, deployments & reliability.",
    },
    "Cybersecurity": {
        "skills": ["network security", "penetration testing", "ethical hacking",
                   "siem", "firewall", "cryptography", "owasp", "vulnerability",
                   "incident response", "soc", "kali", "wireshark", "burp suite",
                   "security", "compliance", "iam"],
        "edu": ["computer science", "information technology", "cyber security"],
        "blurb": "Defending systems, networks & data from attackers.",
    },
    "Product Management": {
        "skills": ["product management", "roadmap", "agile", "scrum", "jira",
                   "stakeholder", "user research", "a/b testing", "analytics",
                   "requirements", "prioritization", "market research", "kpi",
                   "product strategy", "wireframing", "sql"],
        "edu": ["business", "mba", "engineering", "economics", "marketing"],
        "blurb": "Owning the 'what' and 'why' of products users love.",
    },
    "UI/UX Design": {
        "skills": ["figma", "sketch", "adobe xd", "photoshop", "illustrator",
                   "wireframing", "prototyping", "user research", "usability",
                   "design systems", "typography", "ui design", "ux design",
                   "interaction design", "html", "css"],
        "edu": ["design", "fine arts", "hci", "communication design"],
        "blurb": "Designing intuitive, beautiful digital experiences.",
    },
    "Digital Marketing": {
        "skills": ["seo", "sem", "google ads", "facebook ads", "social media",
                   "content marketing", "email marketing", "copywriting", "analytics",
                   "google analytics", "branding", "campaign", "marketing",
                   "influencer", "crm", "hubspot"],
        "edu": ["marketing", "business", "mass communication", "mba", "english"],
        "blurb": "Growing brands through channels, content & data.",
    },
    "Finance & Accounting": {
        "skills": ["accounting", "tally", "gst", "excel", "financial modeling",
                   "auditing", "taxation", "sap", "quickbooks", "budgeting",
                   "financial analysis", "valuation", "ifrs", "gaap", "payroll",
                   "accounts payable", "reconciliation"],
        "edu": ["commerce", "b.com", "m.com", "mba finance", "ca", "cfa", "accounting"],
        "blurb": "Managing money, compliance & financial insight.",
    },
    "Mechanical & Core Engineering": {
        "skills": ["autocad", "solidworks", "catia", "ansys", "matlab", "cad",
                   "cam", "manufacturing", "thermodynamics", "gd&t", "cnc",
                   "hvac", "plc", "embedded", "iot", "maintenance", "six sigma",
                   "lean", "quality"],
        "edu": ["mechanical", "electrical", "civil", "electronics", "mechatronics",
                "automobile", "production"],
        "blurb": "Designing & building the physical engineered world.",
    },
    "HR & Operations": {
        "skills": ["recruitment", "talent acquisition", "onboarding", "payroll",
                   "hris", "employee engagement", "training", "performance management",
                   "labor law", "sourcing", "hr", "operations", "vendor management",
                   "process improvement"],
        "edu": ["human resources", "mba hr", "psychology", "business"],
        "blurb": "Hiring, developing & supporting great teams.",
    },
    "Business & Data Analytics": {
        "skills": ["excel", "sql", "power bi", "tableau", "analytics", "reporting",
                   "dashboards", "python", "r", "statistics", "forecasting",
                   "business analysis", "requirements gathering", "sap",
                   "data analysis", "mis"],
        "edu": ["business", "commerce", "economics", "statistics", "mba", "bba"],
        "blurb": "Answering business questions with data.",
    },
    "Teaching & EdTech": {
        "skills": ["teaching", "curriculum", "lesson planning", "classroom management",
                   "tutoring", "training", "e-learning", "lms", "content development",
                   "assessment", "mentoring", "public speaking", "subject matter"],
        "edu": ["education", "b.ed", "m.ed", "english", "mathematics", "science"],
        "blurb": "Teaching, training & building learning products.",
    },
}


def extract_skills(text):
    """Return set of matched canonical skills from the taxonomy."""
    low = " " + text.lower() + " "
    found = set()
    for field, spec in FIELDS.items():
        for skill in spec["skills"]:
            if re.search(rf"(?<![A-Za-z0-9+#.]){re.escape(skill)}(?![A-Za-z0-9+#])", low):
                found.add(skill)
    return found


def match_fields(text, top_n=3):
    low = text.lower()
    skills = extract_skills(text)
    ranked = []
    for field, spec in FIELDS.items():
        matched = [s for s in spec["skills"] if s in skills]
        edu_hits = [e for e in spec["edu"] if e in low]
        # fit: skills dominate, education is a small boost
        fit = min(100, round(len(matched) * 100 / 8) + min(10, 5 * len(edu_hits)))
        if matched or edu_hits:
            ranked.append({
                "field": field,
                "fit": min(fit, 96),
                "matched_skills": sorted(matched)[:12],
                "missing_skills": sorted(set(spec["skills"]) - set(matched))[:6],
                "blurb": spec["blurb"],
                "count": len(matched),
            })
    ranked.sort(key=lambda r: (-r["fit"], -r["count"]))
    top = ranked[:top_n]
    return {
        "top_fields": top,
        "radar": {
            "labels": [r["field"] for r in ranked[:6]],
            "values": [r["fit"] for r in ranked[:6]],
        },
        "all_skills": sorted(skills),
        "skill_count": len(skills),
    }


def recommend_jobs(text, fields, db_jobs, limit=12):
    """Score local jobs by skill overlap + field match; merge Adzuna if configured."""
    skills = extract_skills(text)
    top_field_names = [f["field"] for f in fields]

    scored = []
    for job in db_jobs:
        job_skills = {s.lower() for s in job.skill_list}
        overlap = job_skills & skills
        score = len(overlap) * 3
        if job.field in top_field_names:
            score += 6
        elif any(job.field and job.field.split(" ")[0].lower() in f["field"].lower()
                 for f in fields):
            score += 3
        if score > 0:
            scored.append({
                "title": job.title, "company": job.company,
                "location": job.location, "salary": job.salary,
                "field": job.field, "url": job.url or "#",
                "source": job.source,
                "match_skills": sorted(overlap)[:6],
                "score": score,
            })
        if job.field in top_field_names and not any(s["title"] == job.title for s in scored):
            scored.append({  # field match with zero skill overlap still worth showing
                "title": job.title, "company": job.company,
                "location": job.location, "salary": job.salary,
                "field": job.field, "url": job.url or "#",
                "source": job.source, "match_skills": [],
                "score": 6,
            })
    scored.sort(key=lambda j: -j["score"])
    result = scored[:limit]

    live = _adzuna_jobs(fields, skills)
    if live:
        merged = live + result
        merged.sort(key=lambda j: -j["score"])
        result = merged[:limit]
    return result


def _adzuna_jobs(fields, skills):
    app_id = os.getenv("ADZUNA_APP_ID")
    app_key = os.getenv("ADZUNA_APP_KEY")
    if not app_id or not app_key or not fields:
        return []
    try:
        import requests
        country = os.getenv("ADZUNA_COUNTRY", "in")
        query = " ".join(list(skills)[:3]) or fields[0]["field"]
        resp = requests.get(
            f"https://api.adzuna.com/v1/api/jobs/{country}/search/1",
            params={"app_id": app_id, "app_key": app_key, "results_per_page": 8,
                    "what": query, "content-type": "application/json"},
            timeout=8)
        data = resp.json()
        out = []
        for item in data.get("results", []):
            desc = (item.get("description") or "").lower()
            overlap = [s for s in skills if s in desc][:6]
            out.append({
                "title": item.get("title", "Role"),
                "company": (item.get("company") or {}).get("display_name", "—"),
                "location": (item.get("location") or {}).get("display_name", ""),
                "salary": (f"₹{item['salary_min']:,.0f}+" if item.get("salary_min") else ""),
                "field": fields[0]["field"],
                "url": item.get("redirect_url", "#"),
                "source": "adzuna",
                "match_skills": overlap,
                "score": 5 + len(overlap) * 3,
            })
        return out
    except Exception:
        return []

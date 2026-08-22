"""Downloadable PDF analysis reports (ReportLab)."""
import os
import secrets
from datetime import datetime


def build_report(export_folder, user_label, quality=None, ai=None, careers=None,
                 filename="resume"):
    """Compose a single PDF report from whichever analyses are available."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import (HRFlowable, Paragraph, SimpleDocTemplate,
                                    Spacer, Table, TableStyle)

    token = secrets.token_urlsafe(12)
    path = os.path.join(export_folder, f"report-{token}.pdf")

    navy = colors.HexColor("#12213A")
    cyan = colors.HexColor("#0E7490")
    grey = colors.HexColor("#5B6779")
    light = colors.HexColor("#F1F5F9")

    H = ParagraphStyle("H", fontName="Helvetica-Bold", fontSize=20, textColor=navy)
    SUB = ParagraphStyle("SUB", fontName="Helvetica", fontSize=10, textColor=grey)
    H2 = ParagraphStyle("H2", fontName="Helvetica-Bold", fontSize=13,
                        textColor=cyan, spaceBefore=14, spaceAfter=6)
    BODY = ParagraphStyle("BODY", fontName="Helvetica", fontSize=9.5, leading=13)
    SMALL = ParagraphStyle("SMALL", fontName="Helvetica", fontSize=8, textColor=grey)
    CELL = ParagraphStyle("CELL", fontName="Helvetica", fontSize=8.5, leading=11)

    story = [
        Paragraph("TruthLens AI — Resume Intelligence Report", H),
        Spacer(1, 2),
        Paragraph(f"Prepared for <b>{user_label}</b> · File: {filename} · "
                  f"{datetime.now():%d %B %Y, %I:%M %p}", SUB),
        Spacer(1, 6),
        HRFlowable(width="100%", thickness=1, color=cyan),
    ]

    # headline score cards
    cards = []
    if quality and quality.get("ok"):
        cards.append(["Resume Score", f"{quality['score']}/100",
                      f"Grade {quality.get('grade', '-')}"])
    if ai and ai.get("ok"):
        cards.append(["AI-Writing Probability", f"{ai['ai_probability']}%",
                      ai.get("band", "")])
    if cards:
        row = [[Paragraph(f"<font size='8' color='#5B6779'>{c[0].upper()}</font><br/>"
                         f"<font size='18' color='#12213A'><b>{c[1]}</b></font><br/>"
                         f"<font size='8' color='#0E7490'>{c[2]}</font>", BODY)
                for c in cards]]
        tbl = Table(row, colWidths=[8.2 * cm] * len(cards))
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), light),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#D5DEEA")),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D5DEEA")),
            ("TOPPADDING", (0, 0), (-1, -1), 10),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ]))
        story += [Spacer(1, 10), tbl]

    if quality and quality.get("ok"):
        story.append(Paragraph("Category Breakdown", H2))
        data = [[Paragraph(f"<b>{k}</b>", CELL),
                 Paragraph(f"{v['score']} / {v['max']}", CELL)] for k, v in
                quality["categories"].items()]
        _table(story, [["Category", "Score"]] + data, [10 * cm, 6 * cm], light, CELL)

        top_issues = quality.get("issues", [])[:10]
        if top_issues:
            story.append(Paragraph(f"Top Issues ({len(quality.get('issues', []))} total)", H2))
            rows = [[Paragraph(f"<b>{i['severity'].upper()}</b>", CELL),
                     Paragraph(i["message"], CELL),
                     Paragraph(i["suggestion"], CELL)] for i in top_issues]
            _table(story, [["Severity", "Issue", "Fix"]] + rows,
                   [2 * cm, 7 * cm, 7 * cm], light, CELL)

    if ai and ai.get("ok"):
        story.append(Paragraph("AI-Writing Signals", H2))
        rows = [[Paragraph(s["name"], CELL), Paragraph(s["value"], CELL),
                 Paragraph(f"{s['score']}", CELL)] for s in ai.get("signals", [])]
        _table(story, [["Signal", "Observation", "AI-ness (0–100)"]] + rows,
               [4 * cm, 9 * cm, 3 * cm], light, CELL)
        flagged = ai.get("flagged_sentences", [])[:4]
        if flagged:
            story.append(Paragraph("Most AI-Sounding Sentences", H2))
            for f in flagged:
                story.append(Paragraph(
                    f"• <b>({f['score']}%)</b> “{_esc(f['sentence'])}” — <i>{_esc(f['reason'])}</i>",
                    BODY))
                story.append(Spacer(1, 3))

    if careers:
        story.append(Paragraph("Career-Field Matches", H2))
        rows = []
        for f_ in careers.get("top_fields", []):
            rows.append([Paragraph(f_["field"], CELL),
                         Paragraph(f"{f_['fit']}%", CELL),
                         Paragraph(", ".join(f_["matched_skills"][:8]), CELL)])
        _table(story, [["Field", "Fit", "Matched skills"]] + rows,
               [4.5 * cm, 1.8 * cm, 9.5 * cm], light, CELL)

    story += [Spacer(1, 16), HRFlowable(width="100%", thickness=0.5, color=grey),
              Spacer(1, 4),
              Paragraph("AI-detection results are probabilistic estimates based on "
                        "writing-style signals — not definitive verdicts. No detector "
                        "(video or text) is fully accurate. Generated by TruthLens AI.",
                        SMALL)]

    SimpleDocTemplate(path, pagesize=A4, leftMargin=1.8 * cm, rightMargin=1.8 * cm,
                      topMargin=1.6 * cm, bottomMargin=1.6 * cm,
                      title="TruthLens AI Report").build(story)
    return token, path


def _esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def _table(story, data, widths, light, CELL):
    from reportlab.lib import colors
    from reportlab.platypus import Spacer, Table, TableStyle
    tbl = Table(data, colWidths=widths, repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#12213A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 8.5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D5DEEA")),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(Spacer(1, 4))
    story.append(tbl)

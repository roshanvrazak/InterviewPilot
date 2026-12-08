import io
import math
from html import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


def safe_text(value):
    return escape(value.strip()) if isinstance(value, str) else ""


def valid_score(value, maximum=10):
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and 0 <= value <= maximum
        and math.isfinite(value)
    )


def score_label(value):
    return f"{value}/10" if valid_score(value) else "Unavailable"


class PdfGeneratorService:
    @staticmethod
    def generate_pdf(scorecard_data: dict) -> bytes:
        data = scorecard_data if isinstance(scorecard_data, dict) else {}
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(buffer, pagesize=letter, rightMargin=72, leftMargin=72, topMargin=72, bottomMargin=36)
        styles = getSampleStyleSheet()
        styles["Heading2"].textColor = colors.HexColor("#146b60")
        story = [Paragraph("InterviewPilot - Practice Interview Feedback", styles["Heading1"]), Spacer(1, 12)]

        # Only generated text is escaped; ReportLab markup below is application-owned.
        for field, title in [("tailored_tips", "Try next time"), ("gap_analysis", "Areas to improve")]:
            values = data.get(field)
            items = [safe_text(item) for item in values if safe_text(item)] if isinstance(values, list) else []
            if items:
                story.append(Paragraph(title, styles["Heading2"]))
                for item in items:
                    story.append(Paragraph(f"• {item}", styles["Normal"]))
                story.append(Spacer(1, 12))

        summary = safe_text(data.get("summary"))
        if summary:
            story.extend([Paragraph("Summary", styles["Heading2"]), Paragraph(summary, styles["Normal"]), Spacer(1, 12)])

        story.append(Paragraph(f"Overall score: {score_label(data.get('overall_score'))}", styles["Heading2"]))
        categories = data.get("categories")
        if isinstance(categories, dict):
            for name, category in categories.items():
                if not isinstance(name, str) or not name.strip() or not isinstance(category, dict):
                    continue
                label = safe_text(name.replace("_", " ").title())
                feedback = safe_text(category.get("feedback"))
                story.append(Paragraph(f"<b>{label} ({score_label(category.get('score'))}):</b> {feedback}", styles["Normal"]))
                story.append(Spacer(1, 6))

        match = data.get("jd_match_score")
        if valid_score(match, 100):
            story.append(Paragraph(f"Job-description match: {match}%", styles["Normal"]))
        doc.build(story)
        result = buffer.getvalue()
        buffer.close()
        return result

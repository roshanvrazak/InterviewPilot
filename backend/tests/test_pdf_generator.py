import unittest
import fitz

from app.services.pdf_generator import PdfGeneratorService


class PdfGeneratorTests(unittest.TestCase):
    def test_rendered_pdf_branding_units_zero_missing_and_improvement_order(self):
        pdf = PdfGeneratorService.generate_pdf({
            "overall_score": 7.5,
            "summary": "Synthetic grounded summary.",
            "tailored_tips": ["Explain the outcome."],
            "categories": {"communication": {"score": 0}, "depth": {"score": None}},
            "jd_match_score": 75,
        })
        with fitz.open(stream=pdf, filetype="pdf") as document:
            text = "\n".join(page.get_text() for page in document)
        self.assertIn("InterviewPilot - Practice Interview Feedback", text)
        self.assertIn("Overall score: 7.5/10", text)
        self.assertIn("Communication (0/10)", text)
        self.assertIn("Depth (Unavailable)", text)
        self.assertIn("Job-description match: 75%", text)
        self.assertLess(text.index("Explain the outcome."), text.index("Synthetic grounded summary."))
        self.assertLess(text.index("Synthetic grounded summary."), text.index("Overall score:"))
        self.assertNotIn("VoiceAI", text)
        self.assertNotIn("Replay", text)
        # No JD in the serialized export payload means no invented match.
        with fitz.open(stream=PdfGeneratorService.generate_pdf({"overall_score": None}), filetype="pdf") as document:
            missing_text = "\n".join(page.get_text() for page in document)
        self.assertIn("Overall score: Unavailable", missing_text)
        self.assertNotIn("Job-description match", missing_text)

    def test_missing_optional_and_generated_markup_do_not_break_pdf(self):
        for scorecard in [
            {},
            {"overall_score": None, "summary": None, "categories": None},
            {
                "overall_score": 0,
                "summary": "Use <concrete> examples & explain x < y.",
                "categories": {"A < B": {"score": 7.5, "feedback": "Never invent </b> markup."}},
                "gap_analysis": [None, {}, "Add <evidence>."],
                "tailored_tips": "not a list",
            },
            {"categories": {"bad": None, "invalid": "text"}, "gap_analysis": None},
        ]:
            with self.subTest(scorecard=scorecard):
                pdf = PdfGeneratorService.generate_pdf(scorecard)
                self.assertTrue(pdf.startswith(b"%PDF-"))
                self.assertIn(b"%%EOF", pdf)


if __name__ == "__main__":
    unittest.main()

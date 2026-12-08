import unittest

from app.services.pdf_generator import PdfGeneratorService


class PdfGeneratorTests(unittest.TestCase):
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

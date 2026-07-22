const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const pdfParse = require("pdf-parse");
const OpenAI = require("openai");
require("dotenv").config();

const app = express();

// File size limit: 5MB
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// POST /feedback
app.post("/feedback", upload.single("resumeFile"), async (req, res) => {
  try {
    // Validate file exists
    if (!req.file) {
      return res.status(400).json({ feedback: "No file uploaded." });
    }

    // Parse PDF
    const pdfBuffer = fs.readFileSync(req.file.path);
    const pdfData = await pdfParse(pdfBuffer);
    const resumeText = pdfData.text || "";
    fs.unlinkSync(req.file.path); // Delete temp file

    if (!resumeText.trim()) {
      return res.status(400).json({ feedback: "Could not extract text from the PDF. Please try a different file." });
    }

    // Optional job description
    const jobDescription = req.body.jobDescription || "";
    const hasJobDescription = jobDescription.trim().length > 0;

    // Build prompt
    const jobMatchSection = hasJobDescription
      ? `
- A Job Match Score from 0 to 100 indicating how well this resume matches the job description below
- Key missing keywords or skills the resume should include based on the job description

Job Description:
${jobDescription}
`
      : "";

    const prompt = `
You are a professional resume coach. Review the following resume and provide:
- Resume Score: A score from 0 to 100 based on structure, clarity, and strength (format exactly as "Resume Score: XX")
${hasJobDescription ? `- Job Match Score: A score from 0 to 100 for how well the resume matches the job description (format exactly as "Job Match Score: XX")` : ""}
- Three Main Strengths: List exactly 3 strengths
- Three Suggestions for Improvement: List exactly 3 actionable suggestions
- Overall Comments: A short paragraph with overall advice
${jobMatchSection}

Resume:
${resumeText}
    `;

    const chat = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: prompt }],
    });

    res.json({ feedback: chat.choices[0].message.content });

  } catch (err) {
    console.error("Error details:", err);

    // Clean up temp file if it exists
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    res.status(500).json({ feedback: "Error processing resume. Please try again." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ Server running at http://localhost:${PORT}`);
});
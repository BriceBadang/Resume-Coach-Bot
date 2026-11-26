document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('resumeForm');
  const fileInput = document.getElementById('resumeFile');
  const fileDrop = document.getElementById('fileDrop');
  const fileLabel = document.getElementById('fileLabel');
  const initialFileLabel = fileLabel.cloneNode(true);
  const jobDescriptionInput = document.getElementById('jobDescription');
  const submitBtn = document.getElementById('submitBtn');
  const formError = document.getElementById('formError');
  const uploadSection = document.getElementById('uploadSection');
  const loadingSection = document.getElementById('loadingSection');
  const feedbackSection = document.getElementById('feedbackSection');
  const loadingText = document.getElementById('loadingText');
  const resetBtn = document.getElementById('resetBtn');
  const maxFileSize = 5 * 1024 * 1024;

  fileDrop.addEventListener('dragover', (event) => {
    event.preventDefault();
    fileDrop.classList.add('dragover');
  });

  fileDrop.addEventListener('dragleave', () => {
    fileDrop.classList.remove('dragover');
  });

  fileDrop.addEventListener('drop', (event) => {
    event.preventDefault();
    fileDrop.classList.remove('dragover');
    if (event.dataTransfer.files.length) {
      fileInput.files = event.dataTransfer.files;
      updateFileLabel();
    }
  });

  fileInput.addEventListener('change', updateFileLabel);

  function updateFileLabel() {
    const file = fileInput.files[0];
    fileDrop.classList.toggle('file-selected', Boolean(file));
    if (file) {
      fileLabel.textContent = `✅ ${file.name}`;
    } else {
      fileLabel.replaceChildren(...initialFileLabel.cloneNode(true).childNodes);
    }
    setFormError('');
  }

  function setFormError(message) {
    formError.textContent = message;
    formError.classList.toggle('hidden', !message);
  }

  const loadingMessages = [
    'Analyzing your resume...',
    'Checking structure and clarity...',
    'Identifying strengths...',
    'Generating suggestions...',
    'Almost done...',
  ];

  resetBtn.addEventListener('click', () => {
    form.reset();
    updateFileLabel();
    feedbackSection.classList.add('hidden');
    uploadSection.classList.remove('hidden');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitBtn.disabled) return;

    const file = fileInput.files[0];
    if (!file) {
      setFormError('Please choose a PDF file first.');
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setFormError('Please upload a PDF file.');
      return;
    }
    if (file.size > maxFileSize) {
      setFormError('Your PDF must be 5 MB or smaller.');
      return;
    }

    const jobDescription = jobDescriptionInput.value.trim();
    const formData = new FormData();
    formData.append('resumeFile', file);
    if (jobDescription) formData.append('jobDescription', jobDescription);

    setFormError('');
    submitBtn.disabled = true;
    uploadSection.classList.add('hidden');
    feedbackSection.classList.add('hidden');
    loadingSection.classList.remove('hidden');

    let messageIndex = 0;
    loadingText.textContent = loadingMessages[messageIndex];
    const messageInterval = setInterval(() => {
      messageIndex = (messageIndex + 1) % loadingMessages.length;
      loadingText.textContent = loadingMessages[messageIndex];
    }, 2000);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);

    let success = false;
    try {
      const response = await fetch('/feedback', {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) {
        setFormError('Resume analysis took too long. Please try again.');
      } else if (!response.ok) {
        setFormError(responseError(response.status, data));
      } else if (!isFeedback(data?.feedback, Boolean(jobDescription))) {
        setFormError('The server returned unexpected feedback. Please try again.');
      } else {
        renderFeedback(data.feedback);
        success = true;
      }
    } catch {
      setFormError(controller.signal.aborted
        ? 'Resume analysis took too long. Please try again.'
        : 'Could not reach the server. Check your connection and try again.');
    } finally {
      clearTimeout(timeout);
      clearInterval(messageInterval);
      submitBtn.disabled = false;
      loadingSection.classList.add('hidden');
      if (success) {
        feedbackSection.classList.remove('hidden');
        feedbackSection.scrollIntoView({ behavior: 'smooth' });
      } else {
        uploadSection.classList.remove('hidden');
      }
    }
  });

  function responseError(status, data) {
    if (typeof data?.error === 'string' && data.error.trim()) return data.error;
    if (status === 413) return 'The upload is too large. Use a PDF up to 5 MB and shorten the job description.';
    if (status === 429) return 'Too many requests. Please wait a moment and try again.';
    return 'Could not analyze your resume. Please try again.';
  }

  function isFeedback(feedback, hasJobDescription) {
    const isScore = (value) => Number.isInteger(value) && value >= 0 && value <= 100;
    const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
    return feedback && isScore(feedback.resumeScore) &&
      (hasJobDescription ? isScore(feedback.jobMatchScore) : feedback.jobMatchScore === null) &&
      isTextList(feedback.strengths) && feedback.strengths.length === 3 &&
      isTextList(feedback.improvements) && feedback.improvements.length === 3 &&
      isTextList(feedback.missingKeywords) && typeof feedback.overallComments === 'string';
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function renderList(id, title, entries) {
    const list = element('ul');
    list.append(...entries.map((entry) => element('li', entry)));
    document.getElementById(id).replaceChildren(element('h3', title), list);
  }

  function renderFeedback(feedback) {
    const { resumeScore, jobMatchScore, strengths, improvements, overallComments, missingKeywords } = feedback;
    const badgeClass = resumeScore >= 75 ? 'score-high' : resumeScore >= 50 ? 'score-mid' : 'score-low';
    document.getElementById('score').replaceChildren(
      element('h3', '📊 Resume Score'),
      element('div', `${resumeScore} / 100`, `score-badge ${badgeClass}`),
      element('p', getScoreComment(resumeScore)),
    );

    const matchSection = document.getElementById('matchScore');
    matchSection.replaceChildren();
    if (jobMatchScore !== null) {
      const wrap = element('div', undefined, 'match-bar-wrap');
      const background = element('div', undefined, 'match-bar-bg');
      const fill = element('div', undefined, 'match-bar-fill');
      fill.style.width = `${jobMatchScore}%`;
      background.append(fill);
      wrap.append(background, element('p', `${jobMatchScore}% match with the job description`, 'match-label'));
      if (missingKeywords.length) {
        wrap.append(element('p', `Missing keywords or skills: ${missingKeywords.join(', ')}`, 'match-label'));
      }
      matchSection.append(element('h3', '🎯 Job Match Score'), wrap);
    }

    renderList('strengths', '✅ Strengths', strengths);
    renderList('improvements', '⚠️ Suggestions for Improvement', improvements);
    document.getElementById('comments').replaceChildren(
      element('h3', '📝 Overall Comments'),
      element('p', overallComments),
    );
  }

  function getScoreComment(score) {
    if (score >= 85) return 'Excellent! Your resume is strong and well-structured.';
    if (score >= 70) return 'Good resume with room for some improvements.';
    if (score >= 50) return 'Decent foundation — follow the suggestions below to strengthen it.';
    return 'Needs significant work. Review the suggestions carefully.';
  }
});

document.addEventListener('DOMContentLoaded', () => {
  const form         = document.getElementById('resumeForm');
  const fileInput    = document.getElementById('resumeFile');
  const fileDrop     = document.getElementById('fileDrop');
  const fileLabel    = document.getElementById('fileLabel');
  const submitBtn    = document.getElementById('submitBtn');
  const uploadSection  = document.getElementById('uploadSection');
  const loadingSection = document.getElementById('loadingSection');
  const feedbackSection = document.getElementById('feedbackSection');
  const loadingText  = document.getElementById('loadingText');
  const resetBtn     = document.getElementById('resetBtn');

  // --- Drag & drop visual feedback ---
  fileDrop.addEventListener('dragover', (e) => {
    e.preventDefault();
    fileDrop.classList.add('dragover');
  });

  fileDrop.addEventListener('dragleave', () => {
    fileDrop.classList.remove('dragover');
  });

  fileDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    fileDrop.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      fileInput.files = e.dataTransfer.files;
      updateFileLabel(e.dataTransfer.files[0].name);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length) {
      updateFileLabel(fileInput.files[0].name);
    }
  });

  function updateFileLabel(name) {
    fileLabel.textContent = `✅ ${name}`;
    fileDrop.classList.add('file-selected');
  }

  // --- Loading message rotation ---
  const loadingMessages = [
    'Analyzing your resume...',
    'Checking structure and clarity...',
    'Identifying strengths...',
    'Generating suggestions...',
    'Almost done...'
  ];

  let msgInterval;
  function startLoadingMessages() {
    let i = 0;
    loadingText.textContent = loadingMessages[0];
    msgInterval = setInterval(() => {
      i = (i + 1) % loadingMessages.length;
      loadingText.textContent = loadingMessages[i];
    }, 2000);
  }

  function stopLoadingMessages() {
    clearInterval(msgInterval);
  }

  // --- Show / hide sections ---
  function showLoading() {
    uploadSection.classList.add('hidden');
    loadingSection.classList.remove('hidden');
    feedbackSection.classList.add('hidden');
    startLoadingMessages();
  }

  function showFeedback() {
    stopLoadingMessages();
    loadingSection.classList.add('hidden');
    feedbackSection.classList.remove('hidden');
    feedbackSection.scrollIntoView({ behavior: 'smooth' });
  }

  function showUpload() {
    feedbackSection.classList.add('hidden');
    loadingSection.classList.add('hidden');
    uploadSection.classList.remove('hidden');
    // Reset form
    form.reset();
    fileLabel.innerHTML = 'Drag & drop your PDF here or <span class="browse">browse</span>';
    fileDrop.classList.remove('file-selected');
  }

  // --- Reset button ---
  resetBtn.addEventListener('click', showUpload);

  // --- Form submit ---
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!fileInput.files.length) {
      alert('Please choose a PDF file first.');
      return;
    }

    const jobDescription = document.getElementById('jobDescription').value.trim();
    const formData = new FormData();
    formData.append('resumeFile', fileInput.files[0]);
    if (jobDescription) {
      formData.append('jobDescription', jobDescription);
    }

    showLoading();

    try {
      const res = await fetch('/feedback', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        throw new Error(`Server error: ${res.status}`);
      }

      const data = await res.json();
      renderFeedback(data.feedback, !!jobDescription);
      showFeedback();

    } catch (err) {
      console.error(err);
      stopLoadingMessages();
      showUpload();
      alert('Something went wrong. Please try again.');
    }
  });

  // --- Render feedback into sections ---
  function renderFeedback(feedback, hasJobDescription) {
    // Score
    const scoreMatch = feedback.match(/Resume Score[:\s]*(\d+)/i);
    const scoreEl = document.getElementById('score');
    if (scoreMatch) {
      const score = parseInt(scoreMatch[1]);
      const badgeClass = score >= 75 ? 'score-high' : score >= 50 ? 'score-mid' : 'score-low';
      scoreEl.innerHTML = `
        <h3>📊 Resume Score</h3>
        <div class="score-badge ${badgeClass}">${score} / 100</div>
        <p>${getScoreComment(score)}</p>
      `;
    } else {
      scoreEl.innerHTML = '';
    }

    // Job match score
    const matchEl = document.getElementById('matchScore');
    if (hasJobDescription) {
      const matchMatch = feedback.match(/Job Match Score[:\s]*(\d+)/i);
      if (matchMatch) {
        const match = parseInt(matchMatch[1]);
        matchEl.innerHTML = `
          <h3>🎯 Job Match Score</h3>
          <div class="match-bar-wrap">
            <div class="match-bar-bg">
              <div class="match-bar-fill" style="width: ${match}%"></div>
            </div>
            <p class="match-label">${match}% match with the job description</p>
          </div>
        `;
      } else {
        matchEl.innerHTML = '';
      }
    } else {
      matchEl.innerHTML = '';
    }

    // Strengths
    const strengthsMatch = feedback.match(/(?:Three Main )?Strengths?[:\s]*([\s\S]*?)(?:Three Suggestions|Suggestions for Improvement|$)/i);
    const strengthsEl = document.getElementById('strengths');
    if (strengthsMatch) {
      strengthsEl.innerHTML = `<h3>✅ Strengths</h3><ul>${formatList(strengthsMatch[1])}</ul>`;
    } else {
      strengthsEl.innerHTML = '';
    }

    // Improvements
    const improvementsMatch = feedback.match(/(?:Three )?Suggestions? for Improvement[:\s]*([\s\S]*?)(?:Overall Comments|$)/i);
    const improvementsEl = document.getElementById('improvements');
    if (improvementsMatch) {
      improvementsEl.innerHTML = `<h3>⚠️ Suggestions for Improvement</h3><ul>${formatList(improvementsMatch[1])}</ul>`;
    } else {
      improvementsEl.innerHTML = '';
    }

    // Overall comments
    const commentsMatch = feedback.match(/Overall Comments?[:\s]*([\s\S]*)/i);
    const commentsEl = document.getElementById('comments');
    if (commentsMatch) {
      const text = commentsMatch[1].replace(/\*\*/g, '').trim();
      commentsEl.innerHTML = `<h3>📝 Overall Comments</h3><p>${text}</p>`;
    } else {
      commentsEl.innerHTML = '';
    }
  }

  function formatList(text) {
    return text
      .replace(/\*\*/g, '')
      .split('\n')
      .filter(line => line.trim().match(/^[-\d•*]/))
      .map(line => `<li>${line.replace(/^[-\d.•*]\s*/, '').trim()}</li>`)
      .join('');
  }

  function getScoreComment(score) {
    if (score >= 85) return 'Excellent! Your resume is strong and well-structured.';
    if (score >= 70) return 'Good resume with room for some improvements.';
    if (score >= 50) return 'Decent foundation — follow the suggestions below to strengthen it.';
    return 'Needs significant work. Review the suggestions carefully.';
  }
});
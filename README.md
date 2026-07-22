# Resume Coach Bot

Resume Coach Bot is a web application that analyzes uploaded resumes and provides AI-generated feedback to help users improve their resume.

## Features

- Upload a resume as a PDF
- Receive suggestions for improvement
- Review overall resume feedback
- Simple and responsive user interface
- Secure handling of API credentials with environment variables

## Built With

- HTML
- CSS
- JavaScript
- Node.js
- Express.js
- OpenAI API

## Project Structure

```text
Resume-Coach-Bot/
├── public/
│   ├── index.html
│   ├── script.js
│   └── style.css
├── server.js
├── package.json
├── package-lock.json
└── .gitignore
```

## Installation

1. Clone the repository:

```bash
git clone https://github.com/BriceBadang/Resume-Coach-Bot.git
```

2. Enter the project folder:

```bash
cd Resume-Coach-Bot
```

3. Install the required packages:

```bash
npm install
```

4. Create a `.env` file in the main project folder.

5. Add your OpenAI API key to the `.env` file:

```env
OPENAI_API_KEY=your_api_key_here
```

> Never upload your `.env` file or API key to GitHub.

## Running the Application

Start the server with:

```bash
node server.js
```

Then open the local address displayed in the terminal. It will likely be:

```text
http://localhost:3000
```

## How to Use

1. Start the application.
2. Open the application in your browser.
3. Upload a resume in PDF format.
4. Submit the resume for analysis.
5. Review the generated feedback and improvement suggestions.

## Future Improvements

- Support DOCX resume uploads
- Add job-description matching
- Add resume scoring
- Improve error handling
- Allow users to download their feedback
- Deploy the application online

## Author

**Brice Badang**

GitHub: [BriceBadang](https://github.com/BriceBadang)

## License

This project was created for educational and portfolio purposes.

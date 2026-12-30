// Prompts to start from, on the Dashboards page: each opens bb's New thread screen with its text, to read, change and send.
export const STARTERS: { title: string; about: string; prompt: string }[] = [
  {
    title: "Branch health",
    about: "Is this branch ready to merge? Checks, reviews, commits and changed files.",
    prompt:
      "Build a dashboard for this branch and keep it refreshing: its pull request with checks and review state, the commits since the base branch, and the changed files with lines added and removed. Put on top whether it is ready to merge, and what is in the way.",
  },
  {
    title: "Test results",
    about: "Failures first, slowest tests, pass rate by folder. A new run shows by itself.",
    prompt:
      "Run this project's tests and write the results to a JSON file. Build a dashboard that reads the file: failures first with their messages, then the slowest tests and the pass rate by folder. When a later run rewrites the file, the dashboard should show it.",
  },
  {
    title: "What changes most",
    about: "Commits per day, busiest files and folders over the last 90 days.",
    prompt:
      "Look at this repository's last 90 days of git history and build a dashboard: commits per day as a calendar, the files and folders that change most, and which of those have no tests. Say on top what deserves attention first.",
  },
  {
    title: "This computer",
    about: "CPU, memory and disk now and over time, from a script you approve.",
    prompt:
      "Build a dashboard of this computer: CPU load, memory and free disk space now, each with its trend, and the processes that use the most. Write one short read-only script source for it. I will read and approve it.",
  },
  {
    title: "Report from a file",
    about: "Point at a CSV or JSON file and get the numbers that matter.",
    prompt: "Build a report from a CSV or JSON file. Ask me which file, look at what is in it, and show the three numbers and two charts that say the most, with a table of the rows behind them.",
  },
  {
    title: "What-if calculator",
    about: "Sliders that show a cost or a date as you move them. No data needed.",
    prompt: "Build a small what-if tool: sliders for monthly users, requests per user and the price per 1,000 requests, showing the monthly cost, the cost per user, and at how many users the cost doubles.",
  },
];

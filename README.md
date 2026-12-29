# Openings

Once a day, this reads the public job boards of the companies in `companies.json` and counts which skills their openings ask for.

- The result is `openings.json` on the branch `data`: title, company, place, link and the names of skills. It holds no text of any ad. Every opening links to the company's own page.
- `read.mjs` does the reading, `text.mjs` finds the skills, and `rules.json` holds the words.
- An opening counts as closed after it was missing on two days. A company that can't be read keeps its last openings for a week.
- When something looks wrong, nothing is replaced, and GitHub sends a mail.

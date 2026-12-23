import { installPageKeyGuard } from '@/content/pageKeyGuard';

// Task 16b: ChatGPT's early key guard, in the page's own world (MAIN), at document_start, so its window
// capture keydown listener comes before every one of ChatGPT's. Without it a ChatGPT listener typed a
// character pressed on a popup control into its composer (live check V12-U7b). ChatGPT only: the Gemini
// app and claude.ai pass without it, and Google pages enforce Trusted Types on page-world code (this
// uses no Trusted Types sink). What it may and may not do: see content/pageKeyGuard.ts.
export default defineContentScript({
  matches: ['https://chatgpt.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installPageKeyGuard(window);
  },
});

import { registerExplainPortListener } from '@/background/handleExplain';
import { registerEmbedListener } from '@/background/handleEmbed';
import { registerOpenOptionsListener } from '@/background/handleOpenOptions';

export default defineBackground(() => {
  registerExplainPortListener();
  registerEmbedListener();
  registerOpenOptionsListener();
});

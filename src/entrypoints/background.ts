import { registerExplainPortListener } from '@/background/handleExplain';
import { registerEmbedListener } from '@/background/handleEmbed';
import { registerActionClickListener, registerOpenOptionsListener } from '@/background/handleOpenOptions';

export default defineBackground(() => {
  registerExplainPortListener();
  registerEmbedListener();
  registerOpenOptionsListener();
  registerActionClickListener();
});

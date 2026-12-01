/* Voice agents: the list of agents and the agent builder (shell, header, section menu, Overview, Voice and models,
   Conversation, Transfer). Owner: UI part 1. Sections from other files register with abSection(). */
const AB_SECTIONS = [];
function abSection(def) { AB_SECTIONS.push(def); AB_SECTIONS.sort((a, b) => a.order - b.order); }
function renderAgents() { const v = $('#view-agents'); if (v) v.innerHTML = '<h1 class="h1">Voice agents</h1><p class="sub2">Coming up.</p>'; }

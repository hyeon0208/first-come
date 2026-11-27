// The practice theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in practice.settings.json and the generated practice.settings.ts;
// change them with `astryx experimental theme editor set practice ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {practiceSettings} from './practice.settings';

export const practiceTheme = defineTheme({
  extends: practiceSettings,
  name: 'practice',
});

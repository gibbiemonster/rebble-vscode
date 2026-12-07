import { configureL10n } from '../../l10n';

const bundle = document.body.dataset.l10n;
if (bundle) { configureL10n(JSON.parse(bundle)); }

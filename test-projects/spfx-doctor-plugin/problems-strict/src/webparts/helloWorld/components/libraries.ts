// What a project gets in its bundle by mistake. These packages are in
// every SPFx project, because the build tools use them.
import ms from 'ms';
import oldMs from '../../../../node_modules/finalhandler/node_modules/ms';
import { pick } from 'lodash';
import { escape } from '@microsoft/sp-lodash-subset/lib/index';

export { ms, oldMs, pick, escape };

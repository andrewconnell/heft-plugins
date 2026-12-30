import { PageContext } from '@microsoft/sp-page-context';
import type { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { MockWebPartContext, MockWebPartContextParameters } from '@microsoft/sp-webpart-base/dist/test-api';

/** Gives a web part a context and properties, as a page would. Returns the element that it renders into. */
export async function startWebPart<TProperties extends {}>(
  webPart: BaseClientSideWebPart<TProperties>,
  properties: TProperties
): Promise<HTMLElement> {
  const parameters = new MockWebPartContextParameters();
  // what the web part reads from this.context.pageContext
  const pageContext = { user: { displayName: 'Ada' } } as unknown as PageContext;
  parameters.parentServiceScope.provide(PageContext.serviceKey, pageContext);

  new MockWebPartContext(parameters).initialize(webPart);
  Object.defineProperty(webPart, 'properties', { value: properties });
  // eslint-disable-next-line dot-notation
  await webPart['onInit']();
  return parameters.domElement;
}

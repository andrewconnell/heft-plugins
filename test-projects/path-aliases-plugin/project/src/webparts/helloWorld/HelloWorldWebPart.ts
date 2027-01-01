import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import * as strings from 'HelloWorldWebPartStrings';
import { card } from '@Components/index';
import logo from '@Images/logo.png';
import { settings } from '@settings';
import { items } from '@Store/Store';

export default class HelloWorldWebPart extends BaseClientSideWebPart<{}> {
  public render(): void {
    const titles = items.map(({ title }) => card(title)).join('');
    this.domElement.innerHTML = `<img src="${logo}" alt="${settings.label}">${titles}${strings.PropertyPaneDescription}`;
  }
}

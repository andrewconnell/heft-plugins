import * as chart from 'example-chart';

const ANALYTICS: string = 'https://analytics.example.net/collect/js?id=';

export class ScriptsLibrary {
  private static readonly _tags: string = 'https://tags.example.net/tags/js';

  public readonly help: string = 'https://docs.example.com/scripts';

  // The build compiles to ES5, which changes template strings and classes.
  public load(id: string): void {
    const script: HTMLScriptElement = document.createElement('script');
    script.async = true;
    script.src = `https://maps.example.net/api/js?key=${id}`;
    document.head.appendChild(script);
    this._add(ANALYTICS + encodeURIComponent(id));
    this._add(ScriptsLibrary._tags);
    this._load('https://fonts.example.com/css?family=Roboto', 'css');
    chart.start();
  }

  private _add(url: string): void {
    const script: HTMLScriptElement = document.createElement('script');
    script.src = url;
    document.head.appendChild(script);
  }

  // Its addresses can be style sheets, so the plugin does not list them.
  private _load(url: string, type: 'css' | 'js'): void {
    if (type === 'css') {
      const link: HTMLLinkElement = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      document.head.appendChild(link);
    } else {
      const script: HTMLScriptElement = document.createElement('script');
      script.src = url;
      document.head.appendChild(script);
    }
  }
}

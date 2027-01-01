import { createHash } from 'node:crypto';
import { describe, RefusedError, send, type IAnswer, type IRequest } from './azureRequest.js';
import type { IDestination } from './options.js';

// Azure Storage tells the tenant of an account since 2019-12-12.
// https://learn.microsoft.com/rest/api/storageservices/versioning-for-the-azure-storage-services
const API_VERSION: string = '2021-12-02';
// How Azure says that a blob exists. The last one comes when the account may
// only add blobs.
const EXISTS: string[] = ['BlobAlreadyExists', 'ConditionNotMet', 'BlobImmutableDueToPolicy', 'BlobImmutableDueToLegalHold', 'UnauthorizedBlobOverwrite'];
const ROLE: string = 'the role "Storage Blob Data Contributor" on the container';

export interface IMap {
  /** Path in the output, with "/", and so the name after the prefix. */
  name: string;
  data: Buffer<ArrayBuffer>;
}

/** One container, for one build. */
export class BlobContainer {
  /** The address, for messages. */
  public readonly url: string;

  public constructor(
    private readonly _destination: IDestination,
    private readonly _token: string,
    private readonly _log: (line: string) => void
  ) {
    this.url = `${_destination.origin}/${_destination.container}`;
  }

  /** Throws unless the container is there, and only people with rights can read it. */
  public async checkPrivate(): Promise<void> {
    const url = new URL(this.url);
    url.searchParams.set('restype', 'container');
    // https://learn.microsoft.com/rest/api/storageservices/get-container-properties
    const answer = await this._send({ method: 'HEAD', url }, 'check who can read');
    const { status, headers } = answer;
    // Something between this computer and Azure can answer too, and then the
    // header below is missing for another reason.
    if (status !== 200 || !headers.has('x-ms-version')) {
      throw new Error(
        `Could not find out who can read the container ${this.url} (${describe(answer)}): the answer is not from Azure Storage. Nothing was ` +
          'uploaded. Look for a proxy or a sign-in page between this computer and Azure.'
      );
    }
    // Azure leaves the header out when the container is private.
    if (headers.has('x-ms-blob-public-access')) {
      throw new Error(
        `Everyone on the internet may read the container ${this.url}, and source maps have your source code. Nothing was uploaded. In the ` +
          'Azure portal, change its access level to "Private", or use another container. Do not use the one that serves your bundles.'
      );
    }
  }

  /** Uploads a map. Returns false when the same map is there already. */
  public async upload({ name, data }: IMap): Promise<boolean> {
    const path = `${this._destination.prefix}${name}`.split('/').map(encodeURIComponent).join('/');
    const url = new URL(`${this.url}/${path}`);
    let answer: IAnswer;
    try {
      answer = await this._send(
        {
          method: 'PUT',
          url,
          body: data,
          headers: {
            'Content-Type': 'application/json',
            // Azure refuses the upload if something else arrives.
            'Content-MD5': createHash('md5').update(data).digest('base64'),
            'x-ms-blob-type': 'BlockBlob',
            // Never replace the map of an older release.
            'If-None-Match': '*'
          }
        },
        `upload ${name} to`
      );
    } catch (error) {
      // _send passes on only this one.
      if (!(error instanceof RefusedError)) throw error;
      const { body } = await this._send({ method: 'GET', url }, `compare ${name} with the map in`);
      if (body.equals(data)) return false;
      throw new Error(
        `${url.href} is there already, with another source map. It was not replaced, because an older release can need it. Give each release its ` +
          'own folder, with the version in the "pathPrefix" option in config/heft.json.'
      );
    }
    if (answer.status !== 201 || !answer.headers.has('x-ms-version')) {
      throw new Error(`${this._destination.origin} did not confirm the upload of ${name} (${describe(answer)}). Azure Storage answers with 201 and its version.`);
    }
    return true;
  }

  private async _send(request: Omit<IRequest, 'token'>, action: string): Promise<IAnswer> {
    const { origin } = this._destination;
    try {
      return await send({ ...request, token: this._token, headers: { ...request.headers, 'x-ms-version': API_VERSION } }, this._log);
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { status, what, code, tenant } = error;
      if (request.method === 'PUT' && EXISTS.includes(code)) throw error;
      const fail = (reason: string): Error => new Error(`Could not ${action} ${this.url} (${what}). ${reason}`);
      if (status === 401) {
        throw new Error(
          `${origin} did not accept the sign-in (${what}). ` +
            (tenant
              ? `The account belongs to the tenant ${tenant}. Sign in to that one, with "az login --tenant ${tenant}" on your computer.`
              : 'Sign in again with "az login", to the tenant of the storage account.')
        );
      }
      if (code === 'AuthorizationFailure') {
        throw fail('The network settings of the storage account probably do not let this computer in. Allow its address there.');
      }
      if (status === 403) {
        throw fail(`The account that is signed in may not do this. It needs ${ROLE}. A new role can take some minutes to work.`);
      }
      if (status === 404) {
        throw fail('There is no such container. Create it, with the access level "Private", or correct the "container" option in config/heft.json.');
      }
      throw fail('Look up the status in the documentation of Azure Blob Storage, or try again later.');
    }
  }
}

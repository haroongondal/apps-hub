export type LibraryErrorCode = 'not_found' | 'invalid_name' | 'duplicate_name' | 'cycle' | 'too_new' | 'invalid_place' | 'invalid_source' | 'invalid_date' | 'orphans';

export class LibraryError extends Error {
  code: LibraryErrorCode;

  constructor(code: LibraryErrorCode, message: string = code) {
    super(message);
    this.name = 'LibraryError';
    this.code = code;
  }
}

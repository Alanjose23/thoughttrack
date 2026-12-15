// The reading progress rules (spec 8.3), shared by the server and the demo so they can't drift.
// nextProgress(book, { currentPage, status }, at) -> what the book becomes and which events follow.
//   book: { totalPages, currentPage, status, finishedAt }; currentPage and status are the requested change (either may be undefined).
//   -> { currentPage, status, finishedAt, pagesRead (event amount, 0 for none), finished (log book_finished), unfinished (undo it) }

export function nextProgress(book, { currentPage, status }, at) {
  const total = book.totalPages;
  const pageGiven = currentPage !== undefined;
  let page = currentPage ?? book.currentPage;
  let next = status ?? book.status;

  if (total != null) page = Math.min(page, total);
  if (status === 'finished' && total != null) page = total;
  if (pageGiven && total != null && page === total && page > 0) next = 'finished';
  if (pageGiven && next === 'to-read' && page > book.currentPage) next = 'reading';
  if (pageGiven && !status && book.status === 'finished' && total != null && page < total) next = 'reading';

  return {
    currentPage: page,
    status: next,
    finishedAt: next === 'finished' ? (book.finishedAt ?? at) : null,
    pagesRead: page - book.currentPage,
    finished: next === 'finished' && book.status !== 'finished',
    unfinished: next !== 'finished' && book.status === 'finished',
  };
}

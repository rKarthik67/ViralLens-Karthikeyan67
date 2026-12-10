# Demo video outline

The brief asks for: a short demo, then the one decision you'd defend hardest. ~3-4 minutes total
is plenty. This is a script to read from / follow, not something to read aloud verbatim.

## 1. Demo (≈2 minutes)

1. Sign up with a new account on screen (show the email/password form — no magic, just auth).
2. Upload a real PDF you haven't tuned anything for (a contract, a manual, anything with at
   least a few pages and at least one table, to show both the strength and the known weak spot).
3. While it processes, narrate in one sentence what's happening: "it's extracting text per page,
   chunking it, and embedding each chunk — that's what lets an answer later point at an exact
   page."
4. Ask a real question whose answer is a specific fact in the document. Show the streamed
   answer, then click a citation `[1]` and show the page number + exact snippet it came from.
5. Upload a *new version* of the same file (same filename, one fact changed). Ask the same
   question again — show that the answer now reflects only the new version, not a mix of both.
6. Delete a document. Ask a question that depended on it — show the answer no longer uses it
   (and, if you want to go one step further, show it's gone from the document list entirely).

## 2. The one decision to defend hardest (≈1 minute)

Pick one. The strongest candidate, given the brief's own words, is:

> "I made citations a first-class part of the response, not an afterthought — every answer is
> required to ground itself in numbered source excerpts and the model is explicitly told that
> saying 'I don't know' beats guessing. That's a direct response to the user who said a wrong
> answer is worse than no answer. The cost is that answers are sometimes more hedged or more
> fragmented across citations than a smoother, ungrounded chatbot answer would be — I think
> that's the right trade for a product where someone is making real decisions on what it says."

An equally defensible alternative, if you'd rather talk about the versioning/delete behavior:

> "Replacing a document on re-upload deletes the old version's embeddings outright instead of
> keeping version history. I chose 'gone' over 'archived' because the brief was explicit that
> answers must never come from a stale version — versioning-with-rollback is a bigger feature
> that trades safety for convenience I didn't think was asked for here."

Say which one you actually believe most, in your own words — the point of this section is
showing your judgment, not reciting a script.

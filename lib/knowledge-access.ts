// Knowledge access classification. Stored as content_visibility on sources (documents) and
// sections (guidelines); the database read policies enforce it for every query, including
// the assistant's searches:
//   public        → Public Information: guests, every signed-in user, verified students.
//   authenticated → Enrolled Student Information: verified students and administrators only.
// Access is separate from publication status: content must be both Published (or Ready) and
// allowed for the reader.

export type KnowledgeAccess = "public" | "authenticated"

export const ACCESS_LABELS: Record<KnowledgeAccess, string> = {
  public: "Public",
  authenticated: "Restricted",
}

export const ACCESS_DESCRIPTIONS: Record<KnowledgeAccess, string> = {
  public: "Everyone, without an account (the public assistant and School Guides).",
  authenticated: "Not public: administrators and verified students only. Awaiting public review.",
}

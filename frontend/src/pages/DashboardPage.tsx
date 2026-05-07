import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiGet } from "../api/apiClient";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import axios from "axios";

interface ContactSummary {
  contactId: string;
  firstName: string;
  lastName: string;
  imageUrl: string;
  isOwner: boolean;
}

interface MyContactResponse {
  status: string;
  data: { contactId: string };
}

interface ListResponse {
  status: string;
  data: ContactSummary[];
}

const cardStyle: React.CSSProperties = {
  border: "1px solid #ddd",
  borderRadius: "10px",
  padding: "1rem",
  textAlign: "center",
  background: "#fff",
  boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "0.5rem",
};

const ownerCardStyle: React.CSSProperties = {
  ...cardStyle,
  border: "2px solid #0070c0",
  background: "#f0f7ff",
};

const btnStyle = (color: string): React.CSSProperties => ({
  padding: "0.3rem 0.8rem",
  fontSize: "0.8rem",
  border: "none",
  borderRadius: "4px",
  cursor: "pointer",
  background: color,
  color: "#fff",
  fontWeight: "bold",
});

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [myContactId, setMyContactId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const loadContacts = async () => {
    setIsLoading(true);
    setError(null);
    try {
      try {
        const me = await apiGet<MyContactResponse>("/api/contacts/me");
        setMyContactId(me.data.contactId);
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          setMyContactId(null);
        } else {
          throw err;
        }
      }
      const list = await apiGet<ListResponse>("/api/contacts");
      setContacts(list.data);
    } catch {
      setError("Unable to load contacts. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { loadContacts(); }, []);

  if (isLoading) {
    return <main style={{ padding: "2rem" }}><p>Loading…</p></main>;
  }

  return (
    <main style={{ padding: "2rem", maxWidth: "960px", margin: "0 auto" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
        <h1 style={{ margin: 0 }}>Contacts</h1>
        {!myContactId && (
          <button
            type="button"
            onClick={() => navigate("/contacts/new")}
            style={btnStyle("#0070c0")}
          >
            + Add My Contact
          </button>
        )}
      </div>

      {error && <p role="alert" style={{ color: "red", marginBottom: "1rem" }}>{error}</p>}

      {contacts.length === 0 ? (
        <p>No contacts yet. Be the first to add yours!</p>
      ) : (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
          gap: "1.5rem",
        }}>
          {contacts.map((c) => (
            <div key={c.contactId} style={c.isOwner ? ownerCardStyle : cardStyle}>
              {/* Portrait */}
              {c.imageUrl ? (
                <img
                  src={c.imageUrl}
                  alt={`${c.firstName} ${c.lastName}`}
                  style={{
                    width: "90px", height: "90px", borderRadius: "50%",
                    objectFit: "cover", border: "2px solid #eee",
                  }}
                />
              ) : (
                <div style={{
                  width: "90px", height: "90px", borderRadius: "50%",
                  background: "#aaa", display: "flex", alignItems: "center",
                  justifyContent: "center", fontSize: "1.8rem", color: "#fff",
                }}>
                  {c.firstName[0]}{c.lastName[0]}
                </div>
              )}

              {/* Name */}
              <p style={{ margin: 0, fontWeight: c.isOwner ? "bold" : "normal", fontSize: "0.95rem" }}>
                {c.firstName} {c.lastName}
              </p>

              {c.isOwner && (
                <span style={{ fontSize: "0.72rem", color: "#0070c0", fontWeight: "bold" }}>● You</span>
              )}

              {/* Owner-only actions */}
              {c.isOwner && (
                <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.25rem" }}>
                  <button
                    type="button"
                    onClick={() => navigate(`/contacts/${c.contactId}`)}
                    style={btnStyle("#0070c0")}
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/contacts/${c.contactId}/edit`)}
                    style={btnStyle("#f0a500")}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(c.contactId)}
                    style={btnStyle("#d9534f")}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <DeleteConfirmModal
          contactId={deleteTarget}
          isOpen={true}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => { setDeleteTarget(null); loadContacts(); }}
        />
      )}
    </main>
  );
};

export default DashboardPage;

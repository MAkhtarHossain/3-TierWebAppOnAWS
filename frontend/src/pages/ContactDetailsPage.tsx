import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiGet } from "../api/apiClient";
import axios from "axios";
import DeleteConfirmModal from "../components/DeleteConfirmModal";

interface ContactRecord {
  contactId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  imageUrl: string;
  createdAt: string;
  updatedAt: string;
}

interface ApiSuccessResponse {
  status: string;
  data: ContactRecord;
}

const ContactDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [contact, setContact] = useState<ContactRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    const fetchContact = async () => {
      setIsLoading(true);
      setNotFound(false);
      setErrorMessage(null);
      try {
        const response = await apiGet<ApiSuccessResponse>(`/api/contacts/${id}`);
        setContact(response.data);
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          setNotFound(true);
        } else if (axios.isAxiosError(err) && err.response) {
          setErrorMessage("Failed to load contact information.");
        } else {
          setErrorMessage("Unable to reach the server. Please check your connection.");
        }
      } finally {
        setIsLoading(false);
      }
    };
    fetchContact();
  }, [id]);

  if (isLoading) return <main style={{ padding: "2rem" }}><p>Loading…</p></main>;
  if (notFound) return <main style={{ padding: "2rem" }}><p>No contact information is on file.</p></main>;
  if (errorMessage) return <main style={{ padding: "2rem" }}><p role="alert" style={{ color: "red" }}>{errorMessage}</p></main>;
  if (!contact) return null;

  return (
    <main style={{ padding: "2rem", maxWidth: "500px", margin: "0 auto" }}>
      <h1>Contact Details</h1>

      <img
        src={contact.imageUrl}
        alt="Portrait"
        style={{ width: "140px", height: "140px", borderRadius: "50%", objectFit: "cover", display: "block", marginBottom: "1.5rem", border: "3px solid #ddd" }}
      />

      <dl style={{ lineHeight: "2" }}>
        <dt style={{ fontWeight: "bold" }}>First Name</dt>
        <dd style={{ margin: "0 0 0.5rem" }}>{contact.firstName}</dd>
        <dt style={{ fontWeight: "bold" }}>Last Name</dt>
        <dd style={{ margin: "0 0 0.5rem" }}>{contact.lastName}</dd>
        <dt style={{ fontWeight: "bold" }}>Email</dt>
        <dd style={{ margin: "0 0 0.5rem" }}>{contact.email}</dd>
        {contact.phone && (
          <>
            <dt style={{ fontWeight: "bold" }}>Phone</dt>
            <dd style={{ margin: "0 0 0.5rem" }}>{contact.phone}</dd>
          </>
        )}
      </dl>

      <div style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => navigate(`/contacts/${id}/edit`)}
          style={{ padding: "0.5rem 1.2rem", background: "#f0a500", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          style={{ padding: "0.5rem 1.2rem", background: "#d9534f", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
        >
          Delete
        </button>
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          style={{ padding: "0.5rem 1.2rem", background: "#5cb85c", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
        >
          Done
        </button>
      </div>

      <DeleteConfirmModal
        contactId={id!}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </main>
  );
};

export default ContactDetailsPage;

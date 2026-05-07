import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiDelete } from "../api/apiClient";
import axios from "axios";

interface DeleteConfirmModalProps {
  contactId: string;
  isOpen: boolean;
  onClose: () => void;
  /** Optional: called after successful deletion instead of navigating to /dashboard */
  onDeleted?: () => void;
}

interface ApiErrorResponse {
  status: string;
  message: string;
}

const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  contactId,
  isOpen,
  onClose,
  onDeleted,
}) => {
  const navigate = useNavigate();
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    setErrorMessage(null);
    setIsDeleting(true);
    try {
      await apiDelete(`/api/contacts/${contactId}`);
      if (onDeleted) {
        onDeleted();
      } else {
        navigate("/dashboard");
      }
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response) {
        const data = err.response.data as ApiErrorResponse;
        setErrorMessage(data.message ?? "Failed to delete contact.");
      } else {
        setErrorMessage("Unable to reach the server. Please check your connection.");
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(0,0,0,0.5)",
        zIndex: 1000,
      }}
    >
      <div style={{ background: "#fff", padding: "2rem", borderRadius: "8px", maxWidth: "400px", width: "100%" }}>
        <h2 id="delete-modal-title">Delete Contact</h2>
        <p>Are you sure you want to delete this contact? This action cannot be undone.</p>

        {errorMessage && (
          <p role="alert" style={{ color: "red" }}>{errorMessage}</p>
        )}

        <div style={{ display: "flex", gap: "1rem", marginTop: "1rem" }}>
          <button type="button" onClick={onClose} disabled={isDeleting}>
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isDeleting}
            style={{ background: "#d9534f", color: "#fff", border: "none", borderRadius: "4px", padding: "0.4rem 1rem", cursor: "pointer", fontWeight: "bold" }}
          >
            {isDeleting ? "Deleting…" : "Confirm Delete"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DeleteConfirmModal;

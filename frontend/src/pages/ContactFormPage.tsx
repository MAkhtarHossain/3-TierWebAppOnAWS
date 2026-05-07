import React, { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiPost } from "../api/apiClient";
import axios from "axios";

interface ApiSuccessResponse {
  status: string;
  message: string;
  data: { contactId: string };
}

interface ApiErrorResponse {
  status: string;
  message: string;
  fields?: string[];
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/gif"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const ContactFormPage: React.FC = () => {
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);

  const [fileTypeError, setFileTypeError] = useState<string | null>(null);
  const [fileSizeError, setFileSizeError] = useState<string | null>(null);
  const [apiFieldErrors, setApiFieldErrors] = useState<string[]>([]);
  const [apiMessage, setApiMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setFileTypeError(null);
    setFileSizeError(null);
    setImageFile(null);

    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setFileTypeError("Accepted file types: JPEG, PNG, GIF");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setFileSizeError("Maximum file size is 5 MB");
      return;
    }

    setImageFile(file);
  };

  const resetForm = () => {
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setImageFile(null);
    setFileTypeError(null);
    setFileSizeError(null);
    setApiFieldErrors([]);
    setApiMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiFieldErrors([]);
    setApiMessage(null);
    setSuccessMessage(null);

    // Re-validate file before submit
    if (imageFile && !ACCEPTED_TYPES.includes(imageFile.type)) {
      setFileTypeError("Accepted file types: JPEG, PNG, GIF");
      return;
    }
    if (imageFile && imageFile.size > MAX_FILE_SIZE) {
      setFileSizeError("Maximum file size is 5 MB");
      return;
    }

    const formData = new FormData();
    formData.append("firstName", firstName);
    formData.append("lastName", lastName);
    formData.append("email", email);
    if (phone) formData.append("phone", phone);
    if (imageFile) formData.append("image", imageFile);

    setIsSubmitting(true);
    try {
      const response = await apiPost<ApiSuccessResponse>("/api/contacts", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      // Redirect to contact details page so user can view, edit, or delete
      navigate(`/contacts/${response.data.contactId}`);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response) {
        const data = err.response.data as ApiErrorResponse;
        if (data.fields && data.fields.length > 0) {
          setApiFieldErrors(data.fields);
        }
        if (data.message) {
          setApiMessage(data.message);
        }
      } else {
        setApiMessage("Unable to reach the server. Please check your connection.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main>
      <h1>New Contact</h1>

      {successMessage && (
        <p role="status" style={{ color: "green" }}>
          {successMessage}
        </p>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="firstName">First Name</label>
          <input
            id="firstName"
            type="text"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="lastName">Last Name</label>
          <input
            id="lastName"
            type="text"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="phone">Phone (optional)</label>
          <input
            id="phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="image">Portrait Image</label>
          <input
            id="image"
            type="file"
            accept="image/jpeg,image/png,image/gif"
            onChange={handleFileChange}
            ref={fileInputRef}
            required
          />
          {fileTypeError && (
            <p role="alert" style={{ color: "red" }}>
              {fileTypeError}
            </p>
          )}
          {fileSizeError && (
            <p role="alert" style={{ color: "red" }}>
              {fileSizeError}
            </p>
          )}
        </div>

        {apiFieldErrors.length > 0 && (
          <ul role="alert" style={{ color: "red" }}>
            {apiFieldErrors.map((field) => (
              <li key={field}>{field}</li>
            ))}
          </ul>
        )}

        {apiMessage && (
          <p role="alert" style={{ color: "red" }}>
            {apiMessage}
          </p>
        )}

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Submitting…" : "Submit"}
        </button>
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          style={{ marginLeft: "0.75rem", padding: "0.5rem 1.2rem", background: "#5cb85c", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
        >
          Done
        </button>
      </form>
    </main>
  );
};

export default ContactFormPage;

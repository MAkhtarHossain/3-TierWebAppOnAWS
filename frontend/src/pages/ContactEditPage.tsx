import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPut } from "../api/apiClient";
import axios from "axios";

interface ContactRecord {
  contactId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  imageUrl: string;
}

interface ApiSuccessResponse {
  status: string;
  data: ContactRecord;
}

interface ApiErrorResponse {
  status: string;
  message: string;
  fields?: string[];
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/gif"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const ContactEditPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [newImageFile, setNewImageFile] = useState<File | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fileTypeError, setFileTypeError] = useState<string | null>(null);
  const [fileSizeError, setFileSizeError] = useState<string | null>(null);
  const [apiFieldErrors, setApiFieldErrors] = useState<string[]>([]);
  const [apiMessage, setApiMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;

    const fetchContact = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const response = await apiGet<ApiSuccessResponse>(`/api/contacts/${id}`);
        const c = response.data;
        setFirstName(c.firstName);
        setLastName(c.lastName);
        setEmail(c.email);
        setPhone(c.phone ?? "");
        setCurrentImageUrl(c.imageUrl);
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response) {
          setLoadError("Failed to load contact information.");
        } else {
          setLoadError("Unable to reach the server. Please check your connection.");
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchContact();
  }, [id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setFileTypeError(null);
    setFileSizeError(null);
    setNewImageFile(null);

    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setFileTypeError("Accepted file types: JPEG, PNG, GIF");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setFileSizeError("Maximum file size is 5 MB");
      return;
    }

    setNewImageFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiFieldErrors([]);
    setApiMessage(null);

    if (newImageFile && !ACCEPTED_TYPES.includes(newImageFile.type)) {
      setFileTypeError("Accepted file types: JPEG, PNG, GIF");
      return;
    }
    if (newImageFile && newImageFile.size > MAX_FILE_SIZE) {
      setFileSizeError("Maximum file size is 5 MB");
      return;
    }

    const formData = new FormData();
    formData.append("firstName", firstName);
    formData.append("lastName", lastName);
    formData.append("email", email);
    if (phone) formData.append("phone", phone);
    if (newImageFile) formData.append("image", newImageFile);

    setIsSubmitting(true);
    try {
      await apiPut(`/api/contacts/${id}`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      navigate(`/contacts/${id}`);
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

  if (isLoading) {
    return (
      <main>
        <p>Loading…</p>
      </main>
    );
  }

  if (loadError) {
    return (
      <main>
        <p role="alert" style={{ color: "red" }}>
          {loadError}
        </p>
      </main>
    );
  }

  return (
    <main>
      <h1>Edit Contact</h1>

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
          <label htmlFor="image">Portrait Image (optional — replaces current)</label>
          {currentImageUrl && (
            <div>
              <img
                src={currentImageUrl}
                alt="Current portrait"
                style={{ maxWidth: "150px", display: "block", marginBottom: "0.5rem" }}
              />
            </div>
          )}
          <input
            id="image"
            type="file"
            accept="image/jpeg,image/png,image/gif"
            onChange={handleFileChange}
            ref={fileInputRef}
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
          {isSubmitting ? "Saving…" : "Save Changes"}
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

export default ContactEditPage;

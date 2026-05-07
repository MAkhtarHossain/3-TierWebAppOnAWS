import React from "react";

interface ErrorMessageProps {
  status?: number;
  message?: string;
}

const ErrorMessage: React.FC<ErrorMessageProps> = ({ status, message }) => {
  let displayMessage: string;

  if (status === 403) {
    displayMessage = "You do not have permission to access this resource.";
  } else if (status === 500) {
    displayMessage = "A server error occurred. Please try again later.";
  } else if (!status) {
    displayMessage = "Unable to reach the server. Please check your connection.";
  } else {
    displayMessage = message ?? "An unexpected error occurred.";
  }

  return (
    <p role="alert" style={{ color: "red" }}>
      {displayMessage}
    </p>
  );
};

export default ErrorMessage;

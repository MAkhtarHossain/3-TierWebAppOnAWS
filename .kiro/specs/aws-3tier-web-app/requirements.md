# Requirements Document

## Introduction

This document defines the requirements for a 3-tier web application hosted on AWS. The application collects contact information from website visitors and allows them to upload a picture. Visitors can create an account using Amazon Cognito User Pool, sign in, and manage their own contact information — including viewing, updating, and deleting their records. The contact information is stored in an Amazon RDS SQL Server database, and the uploaded picture is stored in an Amazon S3 bucket. The architecture follows a classic 3-tier pattern: a Presentation Layer (web frontend), an Application Layer (backend API), and a Data Layer (RDS SQL Server and S3).

## Glossary

- **Presentation_Layer**: The web frontend tier responsible for rendering the user interface, collecting visitor input, and communicating with the Application Layer.
- **Application_Layer**: The backend API tier responsible for processing requests from the Presentation Layer, validating data, orchestrating storage operations, and returning responses.
- **Data_Layer**: The persistence tier comprising Amazon RDS SQL Server for structured contact data and Amazon S3 for image file storage.
- **Contact_Form**: The web form presented to visitors for entering contact information and uploading a picture.
- **Contact_Record**: A structured data entry in RDS SQL Server containing a visitor's contact information and a reference to the uploaded image.
- **Visitor**: A user of the website who submits contact information and uploads a picture. A Visitor may be anonymous when browsing or authenticated via the Cognito_User_Pool when managing their own Contact_Record.
- **Authenticated_Visitor**: A Visitor who has successfully signed in through the Cognito_User_Pool and possesses a valid Access_Token.
- **Cognito_User_Pool**: An Amazon Cognito User Pool that manages Visitor registration, authentication, and token issuance.
- **Access_Token**: A JSON Web Token (JWT) issued by the Cognito_User_Pool upon successful authentication, used to authorize API requests.
- **ID_Token**: A JSON Web Token (JWT) issued by the Cognito_User_Pool that contains claims about the authenticated Visitor's identity, including the `sub` claim that uniquely identifies the Visitor.
- **Refresh_Token**: A long-lived token issued by the Cognito_User_Pool alongside the Access_Token, used to obtain a new Access_Token when the current one expires without requiring the Visitor to sign in again.
- **Image_File**: A picture file uploaded by a Visitor through the Contact Form.
- **S3_Bucket**: An Amazon S3 bucket used to store uploaded Image Files.
- **RDS_Instance**: An Amazon RDS SQL Server database instance used to store Contact Records.
- **Portrait_Validator**: A component within the Application Layer that analyzes an uploaded Image File to determine whether it contains a human face in a portrait-style composition.
- **Portrait_Image**: An Image File that contains exactly one clearly visible human face as the primary subject of the photograph.

## Requirements

### Requirement 1: Contact Information Submission

**User Story:** As an Authenticated_Visitor, I want to submit my contact information through a web form, so that the organization can reach out to me.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL display a Contact_Form with fields for first name, last name, email address, phone number, and a required Image_File upload control.
2. WHEN a Visitor attempts to access the Contact_Form, THE Presentation_Layer SHALL require the Visitor to be authenticated with a valid Access_Token before displaying the form.
3. WHEN an Authenticated_Visitor submits the Contact_Form, THE Presentation_Layer SHALL send the contact information, the Image_File, and the Access_Token to the Application_Layer.
4. WHEN the Application_Layer receives a submission, THE Application_Layer SHALL validate that first name, last name, email address, and Image_File are all present and non-empty.
5. WHEN the Application_Layer receives a submission with a valid email address, THE Application_Layer SHALL validate that the email address conforms to the RFC 5322 standard format.
6. WHEN the Application_Layer receives a submission with a phone number, THE Application_Layer SHALL validate that the phone number contains only digits, spaces, hyphens, parentheses, or a leading plus sign.
7. IF the Application_Layer receives a submission with missing required fields, THEN THE Application_Layer SHALL return a descriptive error message identifying the missing fields.
8. IF the Application_Layer receives a submission with an invalid email format, THEN THE Application_Layer SHALL return an error message indicating the email format is invalid.

### Requirement 2: Image Upload

**User Story:** As a Visitor, I want to upload a picture along with my contact information, so that the organization has a visual reference associated with my submission.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL provide a file upload control within the Contact_Form that accepts image files.
2. WHEN a Visitor selects an Image_File, THE Presentation_Layer SHALL validate that the file type is one of JPEG, PNG, or GIF.
3. WHEN a Visitor selects an Image_File, THE Presentation_Layer SHALL validate that the file size does not exceed 5 MB.
4. IF a Visitor selects a file with an unsupported type, THEN THE Presentation_Layer SHALL display an error message stating the accepted file types.
5. IF a Visitor selects a file exceeding 5 MB, THEN THE Presentation_Layer SHALL display an error message stating the maximum allowed file size.
6. WHEN the Application_Layer receives a valid Image_File, THE Application_Layer SHALL pass the Image_File to the Portrait_Validator before storing it.
7. WHEN the Portrait_Validator confirms the Image_File is a Portrait_Image, THE Application_Layer SHALL store the Image_File in the S3_Bucket with a unique key derived from a generated UUID and the original file extension.
8. IF the Portrait_Validator determines the Image_File is not a Portrait_Image, THEN THE Application_Layer SHALL return an error response indicating that the uploaded image must be a portrait photograph of a human being.

### Requirement 3: Portrait Image Validation

**User Story:** As a system operator, I want uploaded images validated to ensure they contain a human portrait, so that the contact records have meaningful and appropriate visual references.

#### Acceptance Criteria

1. WHEN the Portrait_Validator receives an Image_File, THE Portrait_Validator SHALL analyze the image to detect the presence of human faces.
2. WHEN the Portrait_Validator detects exactly one human face in the Image_File, THE Portrait_Validator SHALL classify the image as a Portrait_Image.
3. IF the Portrait_Validator detects no human faces in the Image_File, THEN THE Portrait_Validator SHALL reject the image with a message stating that no human face was detected.
4. IF the Portrait_Validator detects more than one human face in the Image_File, THEN THE Portrait_Validator SHALL reject the image with a message stating that the image must contain exactly one person.
5. WHEN the Portrait_Validator analyzes an Image_File, THE Portrait_Validator SHALL complete the analysis within 5 seconds.
6. IF the Portrait_Validator encounters an error during analysis, THEN THE Portrait_Validator SHALL return an error indicating that image validation could not be completed and the Visitor should retry.

### Requirement 4: Contact Record Persistence

**User Story:** As a system operator, I want contact submissions stored in a relational database, so that I can query and manage visitor data reliably.

#### Acceptance Criteria

1. WHEN the Application_Layer successfully validates a submission, THE Application_Layer SHALL insert a Contact_Record into the RDS_Instance containing first name, last name, email address, phone number, S3 image key, the Cognito user identifier (`sub` claim from the ID_Token), and a submission timestamp.
2. WHEN the Application_Layer successfully stores both the Contact_Record and the Image_File, THE Application_Layer SHALL return a success response to the Presentation_Layer.
3. IF the RDS_Instance is unreachable during a submission, THEN THE Application_Layer SHALL return an error response with a message indicating a temporary service issue.
4. IF the S3_Bucket is unreachable during a submission, THEN THE Application_Layer SHALL return an error response with a message indicating a temporary service issue.
5. IF the Application_Layer fails to store the Image_File after inserting the Contact_Record, THEN THE Application_Layer SHALL remove the previously inserted Contact_Record to maintain data consistency.

### Requirement 5: Submission Confirmation

**User Story:** As a Visitor, I want to receive confirmation after submitting my information, so that I know my submission was received successfully.

#### Acceptance Criteria

1. WHEN the Presentation_Layer receives a success response from the Application_Layer, THE Presentation_Layer SHALL display a confirmation message to the Visitor.
2. WHEN the Presentation_Layer receives an error response from the Application_Layer, THE Presentation_Layer SHALL display a user-friendly error message to the Visitor.
3. WHEN the Presentation_Layer displays a confirmation message, THE Presentation_Layer SHALL reset the Contact_Form fields to their default empty state.

### Requirement 6: Image Storage Security

**User Story:** As a system operator, I want uploaded images stored securely, so that visitor data is protected from unauthorized access.

#### Acceptance Criteria

1. THE Application_Layer SHALL configure the S3_Bucket to block all public access.
2. THE Application_Layer SHALL upload Image Files to the S3_Bucket using server-side encryption with Amazon S3 managed keys (SSE-S3).
3. THE Application_Layer SHALL authenticate to the S3_Bucket using IAM role-based credentials rather than static access keys.

### Requirement 7: Database Security

**User Story:** As a system operator, I want the database secured against common threats, so that visitor contact data remains confidential.

#### Acceptance Criteria

1. THE Data_Layer SHALL encrypt data at rest on the RDS_Instance using AWS-managed encryption keys.
2. THE Application_Layer SHALL connect to the RDS_Instance using encrypted TLS connections.
3. THE Application_Layer SHALL use parameterized queries for all database operations to prevent SQL injection.
4. THE RDS_Instance SHALL be deployed within a private subnet that is not directly accessible from the internet.

### Requirement 8: Application Layer API

**User Story:** As a frontend developer, I want well-defined API endpoints for contact management, so that the Presentation Layer can integrate reliably with the backend.

#### Acceptance Criteria

1. THE Application_Layer SHALL expose a POST endpoint at `/api/contacts` that accepts multipart form data containing contact fields and an Image_File, and requires a valid Access_Token in the Authorization header.
2. THE Application_Layer SHALL expose a GET endpoint at `/api/contacts/{contactId}` that returns the Contact_Record for the specified contact identifier.
3. THE Application_Layer SHALL expose a PUT endpoint at `/api/contacts/{contactId}` that accepts multipart form data containing updated contact fields and an optional replacement Image_File.
4. THE Application_Layer SHALL expose a DELETE endpoint at `/api/contacts/{contactId}` that removes the Contact_Record and associated Image_File.
5. WHEN the Application_Layer receives a request to any `/api/contacts` endpoint, THE Application_Layer SHALL respond with a JSON body containing a status field and a message field.
6. WHEN the Application_Layer successfully processes a submission, THE Application_Layer SHALL respond with HTTP status code 200 and a status field value of "success".
7. WHEN the Application_Layer successfully processes a GET request, THE Application_Layer SHALL respond with HTTP status code 200, a status field value of "success", and a data field containing the Contact_Record.
8. WHEN the Application_Layer successfully processes a DELETE request, THE Application_Layer SHALL respond with HTTP status code 200 and a status field value of "success".
9. IF the Application_Layer receives a request with invalid data, THEN THE Application_Layer SHALL respond with HTTP status code 400 and a status field value of "error".
10. IF the Application_Layer receives a request for a Contact_Record that does not exist, THEN THE Application_Layer SHALL respond with HTTP status code 404 and a status field value of "error".
11. IF the Application_Layer receives a request without a valid Access_Token, THEN THE Application_Layer SHALL respond with HTTP status code 401 and a status field value of "error".
12. IF an Authenticated_Visitor attempts to access a Contact_Record that does not belong to the Authenticated_Visitor, THEN THE Application_Layer SHALL respond with HTTP status code 403 and a status field value of "error".
13. IF the Application_Layer encounters an internal failure, THEN THE Application_Layer SHALL respond with HTTP status code 500 and a status field value of "error".

### Requirement 9: Infrastructure Deployment

**User Story:** As a DevOps engineer, I want the infrastructure defined as code, so that the environment is reproducible and version-controlled.

#### Acceptance Criteria

1. THE Data_Layer SHALL be provisioned using infrastructure-as-code templates that define the RDS_Instance, S3_Bucket, Cognito_User_Pool, VPC, subnets, and security groups.
2. THE Application_Layer SHALL be deployed behind an Application Load Balancer that distributes traffic across availability zones.
3. THE Presentation_Layer SHALL be served through a content delivery mechanism to reduce latency for Visitors.
4. WHEN the infrastructure templates are applied, THE Data_Layer SHALL create the RDS_Instance in a Multi-AZ configuration for high availability.

### Requirement 10: Authentication and Authorization

**User Story:** As a Visitor, I want to create an account and sign in using Amazon Cognito, so that I can securely manage my own contact information.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL provide a sign-up form that collects an email address and a password from the Visitor.
2. WHEN a Visitor submits the sign-up form, THE Application_Layer SHALL register the Visitor in the Cognito_User_Pool using the provided email address as the username.
3. WHEN the Cognito_User_Pool successfully registers a Visitor, THE Cognito_User_Pool SHALL send a verification code to the Visitor's email address.
4. WHEN a Visitor provides a valid verification code, THE Cognito_User_Pool SHALL confirm the Visitor's account.
5. THE Presentation_Layer SHALL provide a sign-in form that collects an email address and a password from the Visitor.
6. WHEN a Visitor submits valid credentials through the sign-in form, THE Cognito_User_Pool SHALL issue an Access_Token, an ID_Token, and a Refresh_Token to the Visitor.
7. WHILE an Authenticated_Visitor holds a valid Access_Token, THE Presentation_Layer SHALL include the Access_Token in the Authorization header of all API requests to protected endpoints.
8. WHEN the Application_Layer receives a request to a protected endpoint, THE Application_Layer SHALL validate the Access_Token against the Cognito_User_Pool before processing the request.
9. IF the Application_Layer receives a request with an expired or invalid Access_Token, THEN THE Application_Layer SHALL return an HTTP 401 response indicating that authentication is required.
10. WHEN the Authenticated_Visitor's Access_Token expires, THE Presentation_Layer SHALL use the Refresh_Token to obtain a new Access_Token from the Cognito_User_Pool without requiring the Visitor to sign in again.
11. IF a Visitor submits sign-up credentials with a password that does not meet the Cognito_User_Pool password policy, THEN THE Presentation_Layer SHALL display an error message describing the password requirements.
12. IF a Visitor submits sign-in credentials that are incorrect, THEN THE Presentation_Layer SHALL display an error message indicating that the email or password is invalid.

### Requirement 11: View Contact Information

**User Story:** As an Authenticated_Visitor, I want to view my submitted contact information, so that I can verify the details the organization has on file for me.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL provide a contact details page that displays the Authenticated_Visitor's first name, last name, email address, phone number, and uploaded Image_File.
2. WHEN an Authenticated_Visitor navigates to the contact details page, THE Presentation_Layer SHALL send a GET request to `/api/contacts/{contactId}` with the Access_Token in the Authorization header.
3. WHEN the Application_Layer receives a valid GET request for a Contact_Record, THE Application_Layer SHALL verify that the Contact_Record belongs to the Authenticated_Visitor identified by the Access_Token.
4. WHEN the Application_Layer confirms ownership of the Contact_Record, THE Application_Layer SHALL return the Contact_Record data including a pre-signed URL for the Image_File stored in the S3_Bucket.
5. WHEN the Presentation_Layer receives the Contact_Record data, THE Presentation_Layer SHALL render the contact fields and display the Image_File using the pre-signed URL.
6. IF the Authenticated_Visitor has not submitted any contact information, THEN THE Presentation_Layer SHALL display a message indicating that no contact information is on file.

### Requirement 12: Update Contact Information

**User Story:** As an Authenticated_Visitor, I want to update my contact information and replace my uploaded image, so that the organization always has my current details.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL provide an edit form pre-populated with the Authenticated_Visitor's current contact information and Image_File.
2. WHEN an Authenticated_Visitor submits the edit form, THE Presentation_Layer SHALL send a PUT request to `/api/contacts/{contactId}` with the updated fields and an optional replacement Image_File.
3. WHEN the Application_Layer receives a valid PUT request, THE Application_Layer SHALL verify that the Contact_Record belongs to the Authenticated_Visitor identified by the Access_Token.
4. WHEN the Application_Layer confirms ownership and validates the updated data, THE Application_Layer SHALL update the Contact_Record in the RDS_Instance with the new field values and a modified timestamp.
5. WHEN the PUT request includes a replacement Image_File, THE Application_Layer SHALL pass the replacement Image_File to the Portrait_Validator before storing it.
6. WHEN the Portrait_Validator confirms the replacement Image_File is a Portrait_Image, THE Application_Layer SHALL store the new Image_File in the S3_Bucket and delete the previous Image_File from the S3_Bucket.
7. WHEN the Application_Layer successfully updates the Contact_Record, THE Application_Layer SHALL return a success response to the Presentation_Layer.
8. IF the Application_Layer fails to update the Contact_Record in the RDS_Instance after storing a new Image_File in the S3_Bucket, THEN THE Application_Layer SHALL delete the newly uploaded Image_File from the S3_Bucket and return an error response, leaving the existing Contact_Record and original Image_File unchanged.
9. IF the PUT request includes a replacement Image_File that the Portrait_Validator rejects, THEN THE Application_Layer SHALL return an error response and leave the existing Contact_Record unchanged.
10. IF the Application_Layer receives a PUT request with invalid field data, THEN THE Application_Layer SHALL return an error response identifying the invalid fields.

### Requirement 13: Delete Contact Information

**User Story:** As an Authenticated_Visitor, I want to delete my contact information, so that I can remove my data from the organization's records.

#### Acceptance Criteria

1. THE Presentation_Layer SHALL provide a delete action on the contact details page that requires the Authenticated_Visitor to confirm the deletion.
2. WHEN an Authenticated_Visitor confirms the deletion, THE Presentation_Layer SHALL send a DELETE request to `/api/contacts/{contactId}` with the Access_Token in the Authorization header.
3. WHEN the Application_Layer receives a valid DELETE request, THE Application_Layer SHALL verify that the Contact_Record belongs to the Authenticated_Visitor identified by the Access_Token.
4. WHEN the Application_Layer confirms ownership, THE Application_Layer SHALL delete the Contact_Record from the RDS_Instance and the associated Image_File from the S3_Bucket.
5. WHEN the Application_Layer successfully deletes both the Contact_Record and the Image_File, THE Application_Layer SHALL return a success response to the Presentation_Layer.
6. WHEN the Presentation_Layer receives a success response for a deletion, THE Presentation_Layer SHALL display a confirmation message and redirect the Authenticated_Visitor to the home page.
7. IF the Application_Layer fails to delete the Image_File from the S3_Bucket after deleting the Contact_Record, THEN THE Application_Layer SHALL log the orphaned S3 object key for manual cleanup and still return a success response to the Presentation_Layer.
8. IF the Application_Layer fails to delete the Contact_Record from the RDS_Instance, THEN THE Application_Layer SHALL return an error response indicating a temporary service issue.

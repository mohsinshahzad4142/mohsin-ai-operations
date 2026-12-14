const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ValidatedEmailSubmission {
  subject: string | null;
  senderEmail: string | null;
  recipientInformation: string | null;
  emailBody: string;
  receivedAt: string | null;
  externalMessageRef: string | null;
  formattedSourceText: string;
}

export function validateEmailSubmissionBody(
  body: Record<string, unknown>,
  maxBodyChars = 50_000
): { error?: string; data?: ValidatedEmailSubmission } {
  const rawSubject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const rawSenderEmail = typeof body.senderEmail === 'string' ? body.senderEmail.trim() : '';
  const recipientInformation =
    typeof body.recipientInformation === 'string' && body.recipientInformation.trim()
      ? body.recipientInformation.trim().slice(0, 500)
      : null;
  const emailBody = typeof body.emailBody === 'string' ? body.emailBody.trim() : '';
  const externalMessageRef =
    typeof body.externalMessageRef === 'string' && body.externalMessageRef.trim()
      ? body.externalMessageRef.trim().slice(0, 255)
      : null;

  if (rawSubject.length > 300) {
    return { error: 'Email subject must be at most 300 characters.' };
  }

  if (rawSenderEmail && (rawSenderEmail.length > 254 || !EMAIL_REGEX.test(rawSenderEmail))) {
    return { error: 'If provided, sender email must be a valid email address.' };
  }

  if (!emailBody) {
    return { error: 'Email body content cannot be empty.' };
  }

  if (emailBody.length > maxBodyChars) {
    return {
      error: `Email body exceeds maximum supported length of ${maxBodyChars.toLocaleString()} characters.`,
    };
  }

  const subject = rawSubject || null;
  const senderEmail = rawSenderEmail || null;

  let receivedAt: string | null = null;
  if (typeof body.receivedAt === 'string' && body.receivedAt.trim()) {
    const parsedDate = new Date(body.receivedAt.trim());
    if (Number.isNaN(parsedDate.getTime())) {
      return { error: 'Received date must be a valid ISO date/time string.' };
    }
    receivedAt = parsedDate.toISOString();
  }

  const headerLines = [
    ...(subject ? [`Subject: ${subject}`] : []),
    ...(senderEmail ? [`From: ${senderEmail}`] : []),
    ...(recipientInformation ? [`To: ${recipientInformation}`] : []),
    ...(receivedAt ? [`Received-At: ${receivedAt}`] : []),
    ...(externalMessageRef ? [`Message-Ref: ${externalMessageRef}`] : []),
  ];

  const lines = headerLines.length > 0 ? [...headerLines, '', emailBody] : [emailBody];

  return {
    data: {
      subject,
      senderEmail,
      recipientInformation,
      emailBody,
      receivedAt,
      externalMessageRef,
      formattedSourceText: lines.join('\n'),
    },
  };
}

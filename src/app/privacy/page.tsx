import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy" };

/** Public page; Google requires a privacy policy address for the Drive connection. */
export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "40px 20px", lineHeight: 1.7 }}>
      <h1>Privacy policy</h1>
      <p className="muted">Auqaf DMS: document management system for Auqaf Rawalpindi. Last updated 25 December 2026.</p>
      <h2>Who can use it</h2>
      <p>Only people who have been given an account by the Zonal Administrator can sign in.</p>
      <h2>What is stored</h2>
      <p>Account details (name, employee ID, designation, and mobile number or email if provided), the documents and details that users submit, and a record of activity such as sign-ins, uploads and approvals, including IP address and browser type. Passwords are stored only in a scrambled (hashed) form.</p>
      <h2>Google Drive</h2>
      <p>The administrator connects one Google account, used only to store submitted documents. The app can access only the files and folders it creates in that Google Drive. It cannot see other files, and it never receives the Google password. It also reads that account&apos;s email address and storage space, to show them to authorised users.</p>
      <p>Google user data is not sold, not used for advertising, and not shared with anyone except the hosting services needed to run the app.</p>
      <h2>Where it is kept</h2>
      <p>Documents are kept in the connected Google Drive. Other records are kept in a database hosted by Neon, and the website is hosted by Vercel.</p>
      <h2>Cookies</h2>
      <p>Cookies are used only to keep users signed in and remember their language.</p>
      <h2>Removing access</h2>
      <p>The administrator can disconnect Google Drive in Settings, or at any time from the Google account&apos;s own security page. For questions, or to correct or remove information, contact the Zonal Administrator, Auqaf Rawalpindi.</p>
      <p><a href="/login">Go to sign in</a></p>
    </main>
  );
}

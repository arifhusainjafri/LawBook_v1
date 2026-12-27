import crypto from 'crypto';
import type {
  ChatMessage,
  Conversation,
  DocumentChunk,
  DocumentPage,
  LegalCase,
  LegalDocument,
  ResearchTemplate,
  SavedAnswer,
  WebSource,
} from '../src/types.ts';

function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
}

function hash(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
}

export const BUILT_IN_TEMPLATES: ResearchTemplate[] = [
  {
    id: 'tpl_agreement_review',
    name: 'Agreement Risk Review',
    category: 'Agreements',
    description: 'Check obligations, provisos, indemnity, termination notice, missing prices, and execution status.',
    promptBody:
      'Review the selected agreement thoroughly. Separate binding obligations, optional services, targets, and proposals. Flag any missing prices, unsigned execution blocks, contradictory addenda, provisos, and termination risks under Indian contract law principles. Never guess missing numbers.',
    isBuiltIn: true,
  },
  {
    id: 'tpl_contradictions',
    name: 'Contradictory Evidence Check',
    category: 'Litigation',
    description: 'Compare notice periods, monetary claims, dates, and witness statements across all selected files.',
    promptBody:
      'Identify all contradictions across the selected documents—especially conflicting notice periods, disputed rupee amounts, signature claims, and timeline discrepancies. Present a side-by-side comparison table distinguishing allegations from admitted facts.',
    isBuiltIn: true,
  },
  {
    id: 'tpl_student_explainer',
    name: 'Student Concept Explainer',
    category: 'Study',
    description: 'Explain statutory provisions, provisos, and legal principles in plain English or Hinglish.',
    promptBody:
      'Explain the key legal issues, relevant statutory sections, and provisos from the selected sources in simple, student-friendly language. Highlight exceptions, negations, and practical exam takeaways without inventing any case law not present in the sources.',
    isBuiltIn: true,
  },
  {
    id: 'tpl_opposing_counsel',
    name: 'Opposing Arguments Brief',
    category: 'Strategy',
    description: 'Draft strongest arguments and counter-arguments using only approved case evidence.',
    promptBody:
      'Outline the strongest arguments available to both Claimant and Respondent strictly from the selected documents. Highlight where evidence is uncertain, unverified, or missing, and list follow-up documents to request.',
    isBuiltIn: true,
  },
  {
    id: 'tpl_chronology',
    name: 'Chronology & Timeline',
    category: 'Case Records',
    description: 'Build a date-wise timeline noting which dates are confirmed, alleged, or uncertain.',
    promptBody:
      'Construct a chronological timeline of every dated event in the selected documents. Clearly mark each entry as confirmed in record, alleged by a party, or uncertain due to scan quality.',
    isBuiltIn: true,
  },
];

export interface SeededWorkspace {
  sampleCase: LegalCase;
  documents: LegalDocument[];
  pages: DocumentPage[];
  chunks: DocumentChunk[];
  webSources: WebSource[];
  conversations: Conversation[];
  messages: ChatMessage[];
  savedAnswers: SavedAnswer[];
}

export function buildSampleWorkspaceForUser(userId: string): SeededWorkspace {
  const now = new Date('2026-12-20T09:30:00Z').toISOString();
  const caseId = id('case');

  const sampleCase: LegalCase = {
    id: caseId,
    ownerId: userId,
    title: 'Kaveri Logistics v. Deccan Cold Chain (Sample)',
    matterCode: 'ARB/BLR/2026/042',
    jurisdiction: 'India — Karnataka (Bengaluru)',
    courtOrForum: 'Ad-hoc Commercial Arbitration Tribunal, Bengaluru',
    description:
      'Fictional Indian commercial dispute involving refrigerated transport SLA claims, a noisy scanned addendum with conflicting notice periods, an unsigned master agreement schedule with a missing unit rate, and an audio deposition transcript.',
    filingDate: '2026-09-14',
    isSample: true,
    archived: false,
    memberIds: [userId],
    createdAt: now,
    updatedAt: now,
  };

  // Document 1: Master Cold-Chain Supply Agreement (unsigned execution + missing price + proviso)
  const doc1Id = id('doc');
  const d1p1 = `MASTER COLD-CHAIN SUPPLY AGREEMENT
(Fictional Sample Record for LawBook AI)

Clause 1. Scope & Parties
This Agreement is proposed between Kaveri Logistics Pvt. Ltd. ("Service Provider"), Bengaluru, and Deccan Cold Chain LLP ("Client"), Mysuru, dated 12 March 2026.

Clause 2. Core Obligations
2.1 The Service Provider shall maintain refrigerated transit temperatures strictly between 2°C and 6°C for perishable pharmaceutical consignments under confirmed purchase orders.
2.2 Maintenance alerts are issued as an optional advisory service only and do not constitute a guarantee of uninterrupted cooling during force majeure grid outages.`;

  const d1p2 = `Clause 5. Commercial Fees & Schedule B Pricing
5.1 Fixed monthly retainer for Base Corridor (Bengaluru–Mysuru): ₹6,50,000 per month plus applicable GST.
5.2 Express Weekend Surge Fee (Schedule B, Line 4): [Amount left blank in draft copy — not specified].
5.3 Provided that no invoice shall become payable until the Client receives signed temperature logs; however, undisputed sums shall not be withheld beyond 30 days from receipt.

Clause 8. Termination & Notice Period
8.1 Either party may terminate this Agreement without cause by giving 30 (thirty) days' prior written notice.
8.2 Notwithstanding Clause 8.1, immediate termination is permitted for material breach if not cured within 10 business days of written notice.`;

  const d1p3 = `Clause 14. Dispute Resolution & Seat
14.1 Any dispute arising out of or in connection with this Agreement shall be referred to a sole arbitrator under the Arbitration and Conciliation Act, 1996.
14.2 The seat and venue of arbitration shall be Bengaluru, Karnataka. Courts at Bengaluru shall have exclusive jurisdiction.

EXECUTION BLOCK
For Kaveri Logistics Pvt. Ltd.:
Signature: _______________________   Date: ____ / ____ / 2026
Name / Designation: Authorised Signatory (not stamped)

For Deccan Cold Chain LLP:
Signature: _______________________   Date: ____ / ____ / 2026
Note: This draft file contains NO signatures or company seals. Execution cannot be inferred from this copy.`;

  const doc1: LegalDocument = {
    id: doc1Id,
    caseId,
    collectionName: 'Agreements',
    uploadedBy: userId,
    title: 'Master Cold-Chain Supply Agreement (Draft v2)',
    fileName: 'Kaveri_Deccan_Master_Agreement_v2.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 248320,
    contentSha256: hash(d1p1 + d1p2 + d1p3),
    category: 'agreement',
    status: 'ready',
    tags: ['Contract', 'Unsigned', 'Missing Price', 'Arbitration'],
    jurisdiction: 'India — Karnataka (Bengaluru)',
    documentDate: '2026-03-12',
    version: 2,
    versions: [
      {
        version: 1,
        summaryNote: 'Initial draft uploaded without Schedule B',
        contentSha256: hash(d1p1),
        pageCount: 2,
        createdAt: '2026-12-10T10:00:00Z',
        createdBy: userId,
      },
      {
        version: 2,
        summaryNote: 'Added Clause 5.3 proviso and blank Schedule B fee line',
        contentSha256: hash(d1p1 + d1p2 + d1p3),
        pageCount: 3,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 3,
    isScanned: false,
    needsReview: true,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Document 2: Noisy Scanned Addendum No. 1 (conflicting notice period + uncertain digit)
  const doc2Id = id('doc');
  const d2p1Raw = `CONFIDENTIAL DRAFT COPY — DO NOT DISTRIBUTE   CONFIDENTIAL
Page 1 of 2   |   Fax: 080-XXXX-XXXX   |   Scan Skew: 2.1 deg
ADDENDUM No. 1 TO COLD-CHAIN SUPPLY AGREEMENT
Dated: 04 Apr 2026  [coffee stain over year digit — reads 2026]

1. Not-ice & Term Amendment:
Either par-ty may termi-nate the agreement with 15 (fifteen) days written
notice [REPLACES Clause 8.1 30-day period — hand-written note in margin:
"subject to partner sign-off"].

2. Interim Cold-Storage Penalty Target:
Proposed target credit for temperature breach > 4 hours: INR 18,50,000
(scan smudge across second digit: could read 18,50,000 OR 13,50,000).
--- broken scan fragment: ~~ |||| __x77 == CONFIDENTIAL DRAFT COPY ---`;

  const d2p1Clean = `ADDENDUM No. 1 TO COLD-CHAIN SUPPLY AGREEMENT
Dated: 04 April 2026

1. Notice & Term Amendment (Contradicts Master Agreement Clause 8.1)
Either party may terminate the agreement with 15 (fifteen) days' written notice.
Margin note (handwritten): "subject to partner sign-off."

2. Interim Cold-Storage Penalty Target (Proposal — uncertain figure)
Proposed target credit for temperature breach exceeding 4 hours: INR 18,50,000 (uncertain digit in scan; may read INR 13,50,000).`;

  const d2p2Raw = `CONFIDENTIAL DRAFT COPY   Page 2 of 2
3. Optional Standby Generator Service
Client may opt in to standby diesel backup; no fixed fee agreed.
Signature block: [partially smudged initials "R.K." only — Deccan LLP stamp absent].
No witness signatures present.  ~~~ DRAFT WATERMARK ~~~`;

  const d2p2Clean = `3. Optional Standby Generator Service
Client may opt in to standby diesel backup; no fixed fee is agreed in this document.
Execution note: Only smudged initials "R.K." appear on the right margin. Deccan Cold Chain LLP stamp and witness signatures are absent. Valid execution is unverified.`;

  const doc2: LegalDocument = {
    id: doc2Id,
    caseId,
    collectionName: 'Scanned Addenda',
    uploadedBy: userId,
    title: 'Addendum No. 1 (Noisy Scanned Copy)',
    fileName: 'Addendum_01_Scanned_Fax.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 412900,
    contentSha256: hash(d2p1Raw + d2p2Raw),
    category: 'case_record',
    status: 'ready',
    tags: ['Scanned', 'Needs Review', 'Contradictory', 'Uncertain Amount'],
    jurisdiction: 'India — Karnataka (Bengaluru)',
    documentDate: '2026-04-04',
    version: 1,
    versions: [
      {
        version: 1,
        summaryNote: 'OCR extracted with noise suppression and uncertainty flags',
        contentSha256: hash(d2p1Raw + d2p2Raw),
        pageCount: 2,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 2,
    isScanned: true,
    needsReview: true,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Document 3: Legal Notice & Reply Extract (allegations vs admissions)
  const doc3Id = id('doc');
  const d3p1 = `LEGAL NOTICE DATED 18 AUGUST 2026 (Sent on behalf of Deccan Cold Chain LLP)
Allegations (disputed by Service Provider):
1. Deccan alleges that on 02 July 2026, Truck KA-01-XX-9099 suffered a compressor failure between Mandya and Mysuru, spoiling vaccines valued by Deccan at ₹18,50,000.
2. Deccan further alleges it validly terminated the contract on 18 August 2026 by giving 15 days' notice under Addendum No. 1.
3. Proposal: Deccan offers full and final settlement if Kaveri pays ₹12,00,000 within 14 days.`;

  const d3p2 = `REPLY TO LEGAL NOTICE DATED 29 AUGUST 2026 (On behalf of Kaveri Logistics Pvt. Ltd.)
1. Kaveri denies liability for ₹18,50,000 and asserts that Addendum No. 1 was never countersigned by a managing partner, so the 30-day notice period under Clause 8.1 of the Master Agreement applies.
2. Admitted fact: Temperature logs confirm Truck KA-01-XX-9099 recorded 9.4°C for 52 minutes on 02 July 2026 during an unplanned highway detour.
3. Counter-claim allegation: Kaveri claims ₹6,50,000 unpaid July retainer remains overdue.`;

  const doc3: LegalDocument = {
    id: doc3Id,
    caseId,
    collectionName: 'Correspondence',
    uploadedBy: userId,
    title: 'Legal Notice & Reply Extract (Aug 2026)',
    fileName: 'Notice_and_Reply_Aug_2026.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sizeBytes: 94110,
    contentSha256: hash(d3p1 + d3p2),
    category: 'case_record',
    status: 'ready',
    tags: ['Notice', 'Allegations', 'Counter-claim'],
    jurisdiction: 'India — Karnataka (Bengaluru)',
    documentDate: '2026-08-29',
    version: 1,
    versions: [
      {
        version: 1,
        summaryNote: 'Uploaded clean DOCX correspondence extract',
        contentSha256: hash(d3p1 + d3p2),
        pageCount: 2,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 2,
    isScanned: false,
    needsReview: false,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Document 4: Arbitration & Conciliation Act, 1996 (Legislation extract)
  const doc4Id = id('doc');
  const d4p1 = `THE ARBITRATION AND CONCILIATION ACT, 1996 (Act No. 26 of 1996) — Reference Extract
Section 7. Arbitration agreement
(1) In this Part, "arbitration agreement" means an agreement by the parties to submit to arbitration all or certain disputes which have arisen or which may arise between them in respect of a defined legal relationship.
(3) An arbitration agreement shall be in writing.
(4) An arbitration agreement is in writing if it is contained in (a) a document signed by the parties; (b) an exchange of letters, telex, telegrams or other means of telecommunication which provide a record of the agreement; or (c) an exchange of statements of claim and defence in which the existence of the agreement is alleged by one party and not denied by the other.`;

  const d4p2 = `Section 21. Commencement of arbitral proceedings
Unless otherwise agreed by the parties, the arbitral proceedings in respect of a particular dispute commence on the date on which a request for that dispute to be referred to arbitration is received by the respondent.

Section 34. Application for setting aside arbitral award
(2) An arbitral award may be set aside by the Court only if the party making the application establishes statutory grounds such as incapacity, invalid arbitration agreement, lack of proper notice, or conflict with the public policy of India.
Provided that an award shall not be set aside merely on the ground of an erroneous application of the law or by reappreciation of evidence (Section 34(2A) proviso).`;

  const doc4: LegalDocument = {
    id: doc4Id,
    caseId,
    collectionName: 'Statutes & Law',
    uploadedBy: userId,
    title: 'Arbitration & Conciliation Act, 1996 (Sections 7, 21, 34)',
    fileName: 'Arbitration_Act_1996_Extracts.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 158400,
    contentSha256: hash(d4p1 + d4p2),
    category: 'legislation',
    status: 'ready',
    tags: ['Statute', 'India', 'Arbitration Act 1996'],
    jurisdiction: 'India — Central',
    documentDate: '1996-08-22',
    version: 1,
    versions: [
      {
        version: 1,
        summaryNote: 'Reference bare-act extract',
        contentSha256: hash(d4p1 + d4p2),
        pageCount: 2,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 2,
    isScanned: false,
    needsReview: false,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Document 5: Audio Deposition Transcript (with timestamps)
  const doc5Id = id('doc');
  const d5p1 = `[00:00:42] Counsel: Mr. Nair, please state when Truck KA-01-XX-9099 crossed the Mandya checkpoint.
[00:01:14] Ramesh Nair (Operations Manager, Kaveri): Our GPS log showed the truck passed at 11:18 AM on 02 July 2026. The cooling unit triggered an amber alert around 12:05 PM, and we diverted to a Mysuru service bay within 52 minutes.
[00:02:38] Counsel: Did you see anyone sign Addendum No. 1?
[00:02:55] Ramesh Nair: I only saw a fax copy with handwritten initials "R.K." on 04 April 2026. I never saw Deccan's managing partner sign it, and I do not know whether the penalty figure written was thirteen lakh fifty thousand or eighteen lakh fifty thousand.`;

  const doc5: LegalDocument = {
    id: doc5Id,
    caseId,
    collectionName: 'Audio & Transcripts',
    uploadedBy: userId,
    title: 'Deposition Recording — Ramesh Nair (Transcript)',
    fileName: 'Deposition_Ramesh_Nair_2026_09.mp3',
    mimeType: 'audio/mpeg',
    sizeBytes: 3824000,
    contentSha256: hash(d5p1),
    category: 'media',
    status: 'ready',
    tags: ['Transcript', 'Timestamps', 'Witness'],
    jurisdiction: 'India — Karnataka (Bengaluru)',
    documentDate: '2026-09-21',
    version: 1,
    versions: [
      {
        version: 1,
        summaryNote: 'Timestamped audio transcript segment',
        contentSha256: hash(d5p1),
        pageCount: 1,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 1,
    isScanned: false,
    needsReview: false,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Document 6: Disputed Invoices Ledger (spreadsheet)
  const doc6Id = id('doc');
  const d6p1 = `DISPUTED INVOICES LEDGER — FY 2026-27 (INR)
Invoice No. | Date | Description | Billed (INR) | Paid (INR) | Status
INV-2026-04 | 2026-04-30 | Base Corridor Retainer (April) | 6,50,000 | 6,50,000 | Paid in full
INV-2026-05 | 2026-05-31 | Base Corridor Retainer (May) | 6,50,000 | 6,50,000 | Paid in full
INV-2026-06 | 2026-06-30 | Base Corridor Retainer (June) | 6,50,000 | 6,50,000 | Paid in full
INV-2026-07 | 2026-07-31 | Base Corridor Retainer (July) | 6,50,000 | 0 | Withheld / Disputed
INV-2026-07S | 2026-07-31 | Express Weekend Surge (Schedule B) | [blank] | 0 | Rate missing in Agreement`;

  const doc6: LegalDocument = {
    id: doc6Id,
    caseId,
    collectionName: 'Financial Records',
    uploadedBy: userId,
    title: 'Disputed Invoices Ledger (FY 2026-27)',
    fileName: 'Invoices_Ledger_FY2026.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    sizeBytes: 42800,
    contentSha256: hash(d6p1),
    category: 'spreadsheet',
    status: 'ready',
    tags: ['Invoices', 'INR', 'Missing Rate'],
    jurisdiction: 'India — Karnataka (Bengaluru)',
    documentDate: '2026-07-31',
    version: 1,
    versions: [
      {
        version: 1,
        summaryNote: 'Spreadsheet parsed preserving blank rate line',
        contentSha256: hash(d6p1),
        pageCount: 1,
        createdAt: now,
        createdBy: userId,
      },
    ],
    pageCount: 1,
    isScanned: false,
    needsReview: true,
    isApproved: true,
    isSample: true,
    hasBinaryPreview: false,
    createdAt: now,
    updatedAt: now,
  };

  // Web Source snapshot
  const webSource: WebSource = {
    id: id('web'),
    caseId,
    documentId: doc4Id,
    url: 'https://www.indiacode.nic.in/handle/123456789/1978',
    sourceKind: 'page',
    title: 'India Code — Arbitration and Conciliation Act, 1996',
    refreshIntervalHours: 168,
    lastFetchedAt: '2026-12-18T06:00:00Z',
    snapshotSha256: hash(d4p1 + d4p2),
    previousSha256: hash(d4p1),
    lastDiffSummary: 'No statutory text change since previous weekly check.',
    isApproved: true,
    status: 'ready',
    createdAt: now,
  };

  const pages: DocumentPage[] = [
    {
      id: id('pg'),
      documentId: doc1Id,
      caseId,
      version: 2,
      pageNumber: 1,
      rawOcrText: d1p1,
      cleanedText: d1p1,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 38, w: 88, h: 24, label: 'Clause 2.1–2.2' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc1Id,
      caseId,
      version: 2,
      pageNumber: 2,
      rawOcrText: d1p2,
      cleanedText: d1p2,
      ocrEngine: 'native',
      qualityScore: 0.98,
      uncertaintyFlags: [
        {
          id: id('flg'),
          kind: 'missing_price',
          snippet: 'Express Weekend Surge Fee (Schedule B, Line 4): [Amount left blank',
          reason: 'Unit price is blank in the uploaded draft. Do not estimate or guess this fee.',
          pageNumber: 2,
          resolved: false,
        },
      ],
      coordinates: [
        { x: 6, y: 24, w: 88, h: 14, label: 'Schedule B blank rate' },
        { x: 6, y: 58, w: 88, h: 22, label: 'Clause 8.1 Notice Period' },
      ],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc1Id,
      caseId,
      version: 2,
      pageNumber: 3,
      rawOcrText: d1p3,
      cleanedText: d1p3,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [
        {
          id: id('flg'),
          kind: 'signature',
          snippet: 'Signature: _______________________ Date: ____ / ____ / 2026',
          reason: 'Execution block is blank and unstamped. Do not infer this contract was signed.',
          pageNumber: 3,
          resolved: false,
        },
      ],
      coordinates: [{ x: 6, y: 48, w: 88, h: 36, label: 'Unsigned execution block' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc2Id,
      caseId,
      version: 1,
      pageNumber: 1,
      rawOcrText: d2p1Raw,
      cleanedText: d2p1Clean,
      ocrEngine: 'gemini_vision',
      qualityScore: 0.62,
      uncertaintyFlags: [
        {
          id: id('flg'),
          kind: 'amount',
          snippet: 'INR 18,50,000 (scan smudge across second digit: could read 18,50,000 OR 13,50,000)',
          reason: 'Smudged digit in fax scan makes the penalty target ambiguous between ₹18,50,000 and ₹13,50,000.',
          pageNumber: 1,
          resolved: false,
        },
        {
          id: id('flg'),
          kind: 'ocr_noise',
          snippet: 'CONFIDENTIAL DRAFT COPY watermark and broken fax fragments suppressed',
          reason: 'Repeated watermark, skew header, and broken fax line noise were kept in raw OCR only.',
          pageNumber: 1,
          resolved: true,
        },
      ],
      coordinates: [
        { x: 6, y: 24, w: 86, h: 20, label: '15-day notice contradiction' },
        { x: 6, y: 54, w: 86, h: 22, label: 'Smudged INR amount' },
      ],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc2Id,
      caseId,
      version: 1,
      pageNumber: 2,
      rawOcrText: d2p2Raw,
      cleanedText: d2p2Clean,
      ocrEngine: 'gemini_vision',
      qualityScore: 0.71,
      uncertaintyFlags: [
        {
          id: id('flg'),
          kind: 'signature',
          snippet: 'Only smudged initials "R.K." appear on the right margin. Stamp absent.',
          reason: 'No company stamp or witness signatures found; valid execution cannot be confirmed.',
          pageNumber: 2,
          resolved: false,
        },
      ],
      coordinates: [{ x: 6, y: 36, w: 84, h: 26, label: 'Partial initials "R.K."' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc3Id,
      caseId,
      version: 1,
      pageNumber: 1,
      rawOcrText: d3p1,
      cleanedText: d3p1,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 18, w: 88, h: 52, label: 'Notice allegations & proposal' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc3Id,
      caseId,
      version: 1,
      pageNumber: 2,
      rawOcrText: d3p2,
      cleanedText: d3p2,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 18, w: 88, h: 52, label: 'Reply & admitted 52-minute excursion' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc4Id,
      caseId,
      version: 1,
      pageNumber: 1,
      rawOcrText: d4p1,
      cleanedText: d4p1,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 20, w: 88, h: 54, label: 'Section 7 Arbitration agreement' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc4Id,
      caseId,
      version: 1,
      pageNumber: 2,
      rawOcrText: d4p2,
      cleanedText: d4p2,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 34, w: 88, h: 42, label: 'Section 34(2A) proviso' }],
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc5Id,
      caseId,
      version: 1,
      pageNumber: 1,
      rawOcrText: d5p1,
      cleanedText: d5p1,
      ocrEngine: 'transcript',
      qualityScore: 0.93,
      uncertaintyFlags: [],
      coordinates: [{ x: 6, y: 24, w: 88, h: 48, label: 'Timestamped deposition' }],
      mediaStartSec: 42,
      mediaEndSec: 175,
      isCorrected: false,
      updatedAt: now,
    },
    {
      id: id('pg'),
      documentId: doc6Id,
      caseId,
      version: 1,
      pageNumber: 1,
      rawOcrText: d6p1,
      cleanedText: d6p1,
      ocrEngine: 'native',
      qualityScore: 0.99,
      uncertaintyFlags: [
        {
          id: id('flg'),
          kind: 'missing_price',
          snippet: 'INV-2026-07S | Express Weekend Surge (Schedule B) | [blank]',
          reason: 'No unit price or total is listed for the surge invoice line.',
          pageNumber: 1,
          resolved: false,
        },
      ],
      coordinates: [{ x: 6, y: 54, w: 88, h: 20, label: 'Blank Schedule B invoice row' }],
      isCorrected: false,
      updatedAt: now,
    },
  ];

  // Build indexed chunks preserving clause labels, provisos, negations, offsets, and timestamps
  const chunks: DocumentChunk[] = [
    {
      id: id('chk'),
      documentId: doc1Id,
      caseId,
      version: 2,
      chunkIndex: 0,
      clauseLabel: 'Clause 2.1–2.2 (Obligations & Optional Services)',
      hasProviso: false,
      hasNegation: true,
      content: d1p1,
      rawContent: d1p1,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d1p1.length,
      bbox: { x: 6, y: 38, w: 88, h: 24, label: 'Clause 2' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-03-12',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc1Id,
      caseId,
      version: 2,
      chunkIndex: 1,
      clauseLabel: 'Clause 5 & 8 (Fees, Proviso & 30-day Notice)',
      hasProviso: true,
      hasNegation: true,
      content: d1p2,
      rawContent: d1p2,
      pageNumber: 2,
      startOffset: 0,
      endOffset: d1p2.length,
      bbox: { x: 6, y: 24, w: 88, h: 56, label: 'Clause 5 & 8' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-03-12',
      uncertaintyFlags: pages[1].uncertaintyFlags,
    },
    {
      id: id('chk'),
      documentId: doc1Id,
      caseId,
      version: 2,
      chunkIndex: 2,
      clauseLabel: 'Clause 14 & Execution Block (Unsigned)',
      hasProviso: false,
      hasNegation: true,
      content: d1p3,
      rawContent: d1p3,
      pageNumber: 3,
      startOffset: 0,
      endOffset: d1p3.length,
      bbox: { x: 6, y: 48, w: 88, h: 36, label: 'Execution Block' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-03-12',
      uncertaintyFlags: pages[2].uncertaintyFlags,
    },
    {
      id: id('chk'),
      documentId: doc2Id,
      caseId,
      version: 1,
      chunkIndex: 0,
      clauseLabel: 'Addendum No. 1, Sec. 1–2 (15-day Notice & Uncertain Penalty)',
      hasProviso: false,
      hasNegation: false,
      content: d2p1Clean,
      rawContent: d2p1Raw,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d2p1Clean.length,
      bbox: { x: 6, y: 24, w: 86, h: 52, label: 'Addendum 1 Page 1' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-04-04',
      uncertaintyFlags: pages[3].uncertaintyFlags,
    },
    {
      id: id('chk'),
      documentId: doc2Id,
      caseId,
      version: 1,
      chunkIndex: 1,
      clauseLabel: 'Addendum No. 1, Sec. 3 & Partial Initials',
      hasProviso: false,
      hasNegation: true,
      content: d2p2Clean,
      rawContent: d2p2Raw,
      pageNumber: 2,
      startOffset: 0,
      endOffset: d2p2Clean.length,
      bbox: { x: 6, y: 36, w: 84, h: 26, label: 'Partial Initials' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-04-04',
      uncertaintyFlags: pages[4].uncertaintyFlags,
    },
    {
      id: id('chk'),
      documentId: doc3Id,
      caseId,
      version: 1,
      chunkIndex: 0,
      clauseLabel: 'Legal Notice (18 Aug 2026) — Allegations & Settlement Proposal',
      hasProviso: false,
      hasNegation: false,
      content: d3p1,
      rawContent: d3p1,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d3p1.length,
      bbox: { x: 6, y: 18, w: 88, h: 52, label: 'Legal Notice' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-08-18',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc3Id,
      caseId,
      version: 1,
      chunkIndex: 1,
      clauseLabel: 'Reply to Notice (29 Aug 2026) — Denials & Admission',
      hasProviso: false,
      hasNegation: true,
      content: d3p2,
      rawContent: d3p2,
      pageNumber: 2,
      startOffset: 0,
      endOffset: d3p2.length,
      bbox: { x: 6, y: 18, w: 88, h: 52, label: 'Reply Notice' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-08-29',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc4Id,
      caseId,
      version: 1,
      chunkIndex: 0,
      clauseLabel: 'Section 7 — Arbitration Agreement in Writing',
      hasProviso: false,
      hasNegation: true,
      content: d4p1,
      rawContent: d4p1,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d4p1.length,
      bbox: { x: 6, y: 20, w: 88, h: 54, label: 'Section 7' },
      jurisdiction: 'India — Central',
      documentDate: '1996-08-22',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc4Id,
      caseId,
      version: 1,
      chunkIndex: 1,
      clauseLabel: 'Sections 21 & 34(2A) Proviso',
      hasProviso: true,
      hasNegation: true,
      content: d4p2,
      rawContent: d4p2,
      pageNumber: 2,
      startOffset: 0,
      endOffset: d4p2.length,
      bbox: { x: 6, y: 34, w: 88, h: 42, label: 'Section 34(2A)' },
      jurisdiction: 'India — Central',
      documentDate: '1996-08-22',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc5Id,
      caseId,
      version: 1,
      chunkIndex: 0,
      clauseLabel: 'Deposition Audio [00:00:42 – 00:02:55]',
      hasProviso: false,
      hasNegation: true,
      content: d5p1,
      rawContent: d5p1,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d5p1.length,
      bbox: { x: 6, y: 24, w: 88, h: 48, label: 'Audio Transcript' },
      timestampStartSec: 42,
      timestampEndSec: 175,
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-09-21',
      uncertaintyFlags: [],
    },
    {
      id: id('chk'),
      documentId: doc6Id,
      caseId,
      version: 1,
      chunkIndex: 0,
      clauseLabel: 'Invoices Ledger FY 2026-27',
      hasProviso: false,
      hasNegation: false,
      content: d6p1,
      rawContent: d6p1,
      pageNumber: 1,
      startOffset: 0,
      endOffset: d6p1.length,
      bbox: { x: 6, y: 54, w: 88, h: 20, label: 'Blank Surge Line' },
      jurisdiction: 'India — Karnataka (Bengaluru)',
      documentDate: '2026-07-31',
      uncertaintyFlags: pages[10].uncertaintyFlags,
    },
  ];

  // Seed one starter conversation showing a verified cited answer with contradictions & missing price discipline
  const convId = id('conv');
  const starterConv: Conversation = {
    id: convId,
    caseId,
    title: 'Notice period & disputed amount contradictions',
    selectedSourceIds: [doc1Id, doc2Id, doc3Id, doc4Id, doc5Id, doc6Id],
    researchMode: 'chat',
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T10:02:00Z',
    messageCount: 2,
  };

  const sampleCitations = [
    {
      id: id('cit'),
      index: 1,
      documentId: doc1Id,
      documentTitle: doc1.title,
      category: doc1.category,
      chunkId: chunks[1].id,
      version: 2,
      pageNumber: 2,
      clauseLabel: chunks[1].clauseLabel,
      quote: 'Either party may terminate this Agreement without cause by giving 30 (thirty) days\' prior written notice.',
      precision: 'exact_text' as const,
      bbox: { x: 6, y: 58, w: 88, h: 22, label: 'Clause 8.1' },
      verified: true,
      verificationNote: 'Quote matched exact indexed text (v2, Page 2).',
      uncertaintyFlags: [],
    },
    {
      id: id('cit'),
      index: 2,
      documentId: doc2Id,
      documentTitle: doc2.title,
      category: doc2.category,
      chunkId: chunks[3].id,
      version: 1,
      pageNumber: 1,
      clauseLabel: chunks[3].clauseLabel,
      quote: 'Either party may terminate the agreement with 15 (fifteen) days\' written notice.',
      precision: 'region_estimate' as const,
      bbox: { x: 6, y: 24, w: 86, h: 20, label: '15-day notice' },
      verified: true,
      verificationNote: 'Matched cleaned OCR text (v1, Page 1); handwritten margin note flags partner sign-off pending.',
      uncertaintyFlags: chunks[3].uncertaintyFlags,
    },
    {
      id: id('cit'),
      index: 3,
      documentId: doc1Id,
      documentTitle: doc1.title,
      category: doc1.category,
      chunkId: chunks[2].id,
      version: 2,
      pageNumber: 3,
      clauseLabel: chunks[2].clauseLabel,
      quote: 'This draft file contains NO signatures or company seals. Execution cannot be inferred from this copy.',
      precision: 'exact_text' as const,
      bbox: { x: 6, y: 48, w: 88, h: 36, label: 'Unsigned block' },
      verified: true,
      verificationNote: 'Quote matched exact indexed text (v2, Page 3).',
      uncertaintyFlags: chunks[2].uncertaintyFlags,
    },
    {
      id: id('cit'),
      index: 4,
      documentId: doc5Id,
      documentTitle: doc5.title,
      category: doc5.category,
      chunkId: chunks[9].id,
      version: 1,
      pageNumber: 1,
      clauseLabel: chunks[9].clauseLabel,
      quote: 'I do not know whether the penalty figure written was thirteen lakh fifty thousand or eighteen lakh fifty thousand.',
      precision: 'timestamp' as const,
      timestampStartSec: 175,
      timestampEndSec: 195,
      verified: true,
      verificationNote: 'Matched audio transcript timestamp 02:55.',
      uncertaintyFlags: [],
    },
  ];

  const userMsg: ChatMessage = {
    id: id('msg'),
    conversationId: convId,
    caseId,
    role: 'user',
    content: 'What are the main contradictions between the Master Agreement and Addendum No. 1, and is either document properly signed?',
    language: 'English',
    claims: [],
    citations: [],
    contraryEvidence: [],
    gaps: [],
    suggestedFollowups: [],
    isSaved: false,
    createdAt: '2026-12-20T10:00:00Z',
  };

  const assistantMsg: ChatMessage = {
    id: id('msg'),
    conversationId: convId,
    caseId,
    role: 'assistant',
    content: `**Short answer:** There is a direct conflict on the termination notice period (30 days vs. 15 days), an unreadable scanned penalty figure (₹18,50,000 vs. ₹13,50,000), and **neither document copy proves completed execution** by both parties.

### Key Contradictions

| Issue | Master Agreement (Draft v2) | Addendum No. 1 (Scanned Fax) | Evidence Status |
| :--- | :--- | :--- | :--- |
| Termination notice | 30 days' written notice [1] | 15 days' written notice [2] | Direct conflict; margin note says "subject to partner sign-off" |
| Express surge rate | Left blank in Schedule B | No fixed fee agreed | Missing price — cannot be guessed |
| Penalty / loss figure | Not stated | Smudged: ₹18,50,000 or ₹13,50,000 [4] | Uncertain — needs clean original |
| Execution proof | Blank signature lines, no seal [3] | Smudged initials "R.K." only; no stamp | Unverified execution on both |

### Important Distinctions
- **Binding vs. proposed:** The fixed Bengaluru–Mysuru base retainer is ₹6,50,000/month in the draft text, whereas the scanned Addendum penalty is described as a *proposed target credit* [2].
- **Allegation vs. admitted fact:** Deccan alleges a compressor failure caused ₹18,50,000 loss and claims a valid 15-day termination, while Kaveri admits only a 52-minute temperature rise to 9.4°C on 02 July 2026 and disputes liability.
- **Unresolved gaps:** Original ink-signed copies and a completed Schedule B pricing sheet are missing from this record.

*Sample pre-loaded briefing generated from the fictional Kaveri v. Deccan record. Ask a follow-up question to run live research with your selected sources.*`,
    language: 'English',
    modelUsed: 'Sample Pre-loaded Briefing',
    retrievalEngine: 'local_search',
    claims: [
      {
        id: id('clm'),
        text: 'Master Agreement Clause 8.1 specifies 30 days\' written notice for termination without cause.',
        kind: 'obligation',
        citationIndices: [1],
        verified: true,
      },
      {
        id: id('clm'),
        text: 'Addendum No. 1 states 15 days\' written notice, with a handwritten margin note indicating partner sign-off is pending.',
        kind: 'uncertainty',
        citationIndices: [2],
        verified: true,
      },
      {
        id: id('clm'),
        text: 'The uploaded Master Agreement copy contains no signatures or company seals.',
        kind: 'finding',
        citationIndices: [3],
        verified: true,
      },
      {
        id: id('clm'),
        text: 'Witness Ramesh Nair could not confirm whether the scanned penalty figure reads ₹13,50,000 or ₹18,50,000.',
        kind: 'uncertainty',
        citationIndices: [4],
        verified: true,
      },
    ],
    citations: sampleCitations,
    contraryEvidence: [
      'Master Agreement sets 30-day notice, contradicting the 15-day notice cited in Deccan\'s Legal Notice.',
      'Kaveri asserts Addendum No. 1 was never countersigned, whereas Deccan relies on it to terminate.',
    ],
    gaps: [
      'Schedule B Express Weekend Surge Fee is blank in both the agreement and INV-2026-07S.',
      'Signed, stamped originals of the Master Agreement and Addendum No. 1 are not in the knowledge base.',
    ],
    suggestedFollowups: [
      'Is there a valid written arbitration agreement under Section 7 of the 1996 Act?',
      'Build a date-wise timeline showing confirmed vs. alleged events.',
      'Explain Clause 5.3 proviso and the missing Schedule B rate in Hinglish.',
    ],
    isSaved: true,
    createdAt: '2026-12-20T10:02:00Z',
  };

  const savedAnswer: SavedAnswer = {
    id: id('sav'),
    caseId,
    messageId: assistantMsg.id,
    title: 'Master Agreement vs. Addendum No. 1 — Notice & Signature Conflicts',
    content: assistantMsg.content,
    citations: sampleCitations,
    tags: ['Contradictions', 'Signatures', 'Missing Price'],
    createdAt: '2026-12-20T10:05:00Z',
  };

  return {
    sampleCase,
    documents: [doc1, doc2, doc3, doc4, doc5, doc6],
    pages,
    chunks,
    webSources: [webSource],
    conversations: [starterConv],
    messages: [userMsg, assistantMsg],
    savedAnswers: [savedAnswer],
  };
}

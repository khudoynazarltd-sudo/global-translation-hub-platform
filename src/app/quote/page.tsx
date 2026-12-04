"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  createClient,
} from "@/lib/supabase/client";
import {
  prepareUploadFile,
} from "@/lib/files/prepare-upload-file";
import {
  readJsonResponse,
  runWithConcurrency,
  uploadFileWithSignedUrl,
} from "@/lib/files/direct-upload";

type Step =
  | "upload"
  | "language"
  | "document"
  | "purpose"
  | "turnaround"
  | "contact"
  | "review"
  | "result";

const languages = [
  "English",
  "Russian",
  "Tajik",
  "Chinese",
  "Other",
  "Not sure",
];

const targetLanguages = ["English", "Russian", "Tajik", "Chinese"];

const documentTypes = [
  "Birth Certificate",
  "Marriage Certificate",
  "Police Certificate",
  "Passport",
  "Diploma / Academic Certificate",
  "Academic Transcript",
  "Legal Document",
  "Court Document",
  "Medical Document",
  "Business Document",
  "Audio / Video Translation",
  "Other",
];

const purposes = [
  "UK Immigration / Visa",
  "Legal Matter",
  "Court Proceedings",
  "Education",
  "Employment",
  "Business",
  "Personal",
  "Other",
];

const turnaroundOptions = ["Standard", "Priority", "Urgent"];

type PriceGuideItem = {
  documentType: string;
  requiresManualReview: boolean;
  amount: number | null;
};

type SubmissionResult = {
  ok: boolean;
  enquiryId?: string;
  requiresManualReview?: boolean;
  amount?: number | null;
  currency?: string;
  expiresAt?: string;
  message?: string;
};

type PricingOptions = {
  languages: Array<{
    code: string;
    name: string;
    sort_order: number;
  }>;

  services: Array<{
    code: string;
    name: string;
    sort_order: number;
  }>;
};


type QuotePreview = {
  loading: boolean;
  requiresManualReview: boolean;
  amount: number | null;
  currency: string;
};

type DocumentItem = {
  id: string;
  file: File | null;
  documentType: string;
  label: string;
  pageCount: string;
};

type MediaItem = {
  id: string;
  file: File | null;
};

function createClientId() {
  if (
    typeof globalThis.crypto !==
      "undefined" &&
    typeof globalThis.crypto.randomUUID ===
      "function"
  ) {
    return globalThis.crypto.randomUUID();
  }

  return [
    Date.now().toString(36),
    Math.random()
      .toString(36)
      .slice(2),
    Math.random()
      .toString(36)
      .slice(2),
  ].join("-");
}


function formatPrice(value: number) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(value);
}

export default function QuotePage() {
  const [step, setStep] =
    useState<Step>("upload");

  const [documentItems, setDocumentItems] =
    useState<DocumentItem[]>([
      {
        id: "document-1",
        file: null,
        documentType: "",
        label: "",
        pageCount: "",
      },
    ]);

  const addDocumentItem = () => {
    setDocumentItems(
      (current) => [
        ...current,
        {
          id: createClientId(),
          file: null,
          documentType: "",
          label: "",
          pageCount: "",
        },
      ]
    );
  };

  const removeDocumentItem = (
    id: string
  ) => {
    setDocumentItems(
      (current) => {
        if (current.length <= 1) {
          return current;
        }

        return current.filter(
          (item) => item.id !== id
        );
      }
    );
  };

  const updateDocumentFile = (
    id: string,
    nextFile: File | null
  ) => {
    setDocumentItems(
      (current) =>
        current.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  file: nextFile,
                }
              : item
        )
    );
  };

  const handleDocumentFiles = (
    id: string,
    files: FileList | null
  ) => {
    const selectedFiles =
      Array.from(
        files ?? []
      );

    if (
      selectedFiles.length === 0
    ) {
      updateDocumentFile(
        id,
        null
      );

      return;
    }

    const [
      firstFile,
      ...additionalFiles
    ] = selectedFiles;

    updateDocumentFile(
      id,
      firstFile
    );

    if (
      additionalFiles.length > 0
    ) {
      setDocumentItems(
        (current) => [
          ...current,
          ...additionalFiles.map(
            (selectedFile) => ({
              id: createClientId(),
              file: selectedFile,
              documentType: "",
              label: "",
              pageCount: "",
            })
          ),
        ]
      );
    }

    setDocumentType("");
    setMediaItems([
      {
        id: "media-1",
        file: null,
      },
    ]);
    setMediaExternalUrl("");
    setMediaOutputOptions([]);
    setMediaNotes("");
  };

  const updateDocumentType = (
    id: string,
    value: string
  ) => {
    setDocumentItems(
      (current) =>
        current.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  documentType: value,
                }
              : item
        )
    );
  };

  const updateDocumentLabel = (
    id: string,
    value: string
  ) => {
    setDocumentItems(
      (current) =>
        current.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  label: value,
                }
              : item
        )
    );
  };

  const updateDocumentPageCount = (
    id: string,
    value: string
  ) => {
    setDocumentItems(
      (current) =>
        current.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  pageCount: value,
                }
              : item
        )
    );
  };

  const [sourceLanguage, setSourceLanguage] = useState("");
  const [targetLanguage, setTargetLanguage] = useState("English");
  const [documentType, setDocumentType] = useState("");
  const [purpose, setPurpose] = useState("");
  const [turnaround, setTurnaround] = useState("Standard");

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");

  const [
    emailVerificationId,
    setEmailVerificationId,
  ] =
    useState("");

  const [
    emailVerificationCode,
    setEmailVerificationCode,
  ] =
    useState("");

  const [
    emailVerified,
    setEmailVerified,
  ] =
    useState(false);

  const [
    emailVerificationSending,
    setEmailVerificationSending,
  ] =
    useState(false);

  const [
    emailVerificationChecking,
    setEmailVerificationChecking,
  ] =
    useState(false);

  const [
    emailVerificationMessage,
    setEmailVerificationMessage,
  ] =
    useState("");

  const [
    emailVerificationError,
    setEmailVerificationError,
  ] =
    useState("");

  const [mediaItems, setMediaItems] =
    useState<MediaItem[]>([
      {
        id: "media-1",
        file: null,
      },
    ]);

  const addMediaItem = () => {
    setMediaItems(
      (current) => [
        ...current,
        {
          id: createClientId(),
          file: null,
        },
      ]
    );
  };

  const removeMediaItem = (
    id: string
  ) => {
    setMediaItems(
      (current) => {
        const remaining = current.filter(
          (item) => item.id !== id
        );

        return remaining.length > 0
          ? remaining
          : [
              {
                id: createClientId(),
                file: null,
              },
            ];
      }
    );
  };

  const updateMediaFile = (
    id: string,
    nextFile: File | null
  ) => {
    setMediaItems(
      (current) =>
        current.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  file: nextFile,
                }
              : item
        )
    );
  };

  const [mediaExternalUrl, setMediaExternalUrl] =
    useState("");

  const [mediaOutputOptions, setMediaOutputOptions] =
    useState<string[]>([]);

  const [mediaNotes, setMediaNotes] =
    useState("");

  const isMediaService =
    documentType ===
    "Audio / Video Translation";

  const hasMediaSource =
    mediaItems.some(
      (item) => item.file !== null
    ) ||
    mediaExternalUrl.trim() !== "";

  const hasMediaOutput =
    mediaOutputOptions.length > 0;

  const selectedDocumentCount =
    documentItems.filter(
      (item) => item.file !== null
    ).length;

  const multipleDocumentsRequireManualReview =
    !isMediaService &&
    selectedDocumentCount > 1;

  const [authorised, setAuthorised] = useState(false);
  const [authenticityAccepted, setAuthenticityAccepted] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [result, setResult] = useState<SubmissionResult | null>(null);

  const [
    pricingOptions,
    setPricingOptions,
  ] =
    useState<PricingOptions | null>(
      null
    );


  const [
    pricingOptionsError,
    setPricingOptionsError,
  ] =
    useState("");

  const availableDocumentTypes =
    Array.from(
      new Set([
        ...(
          pricingOptions?.services.map(
            (service) =>
              service.name
          ) ?? []
        ),
        ...documentTypes,
      ])
    );


  const [
    quotePreview,
    setQuotePreview,
  ] =
    useState<QuotePreview>({
      loading: false,
      requiresManualReview: false,
      amount: null,
      currency: "GBP",
    });

  const [
    priceGuideLanguage,
    setPriceGuideLanguage,
  ] =
    useState(
      "Russian"
    );

  const [
    priceGuide,
    setPriceGuide,
  ] =
    useState<PriceGuideItem[]>(
      []
    );

  const [
    priceGuideLoading,
    setPriceGuideLoading,
  ] =
    useState(true);

  const [
    priceGuideError,
    setPriceGuideError,
  ] =
    useState("");

  useEffect(() => {
    const searchParams =
      new URLSearchParams(
        window.location.search
      );

    const service =
      searchParams.get(
        "service"
      );


    if (
      service ===
      "audio-video"
    ) {
      setDocumentItems([
        {
          id: "document-1",
          file: null,
          documentType: "",
          label: "",
          pageCount: "",
        },
      ]);

      setDocumentType(
        "Audio / Video Translation"
      );

      setStep(
        "language"
      );

      return;
    }


    if (
      service ===
      "document"
    ) {
      setDocumentType("");

      setMediaItems([
        {
          id: "media-1",
          file: null,
        },
      ]);
      setMediaExternalUrl("");
      setMediaOutputOptions([]);
      setMediaNotes("");

      setStep(
        "upload"
      );
    }
  }, []);

  useEffect(() => {
    const sessionIdKey =
      "gth_analytics_session_id";

    let sessionId =
      window.sessionStorage.getItem(
        sessionIdKey
      );

    if (!sessionId) {
      sessionId =
        createClientId();

      window.sessionStorage.setItem(
        sessionIdKey,
        sessionId
      );
    }

    const trackedStepKey =
      `gth_quote_funnel_${step}`;

    if (
      window.sessionStorage.getItem(
        trackedStepKey
      ) === "1"
    ) {
      return;
    }

    let attribution:
      Record<string, unknown> =
      {};

    const storedAttribution =
      window.sessionStorage.getItem(
        "gth_analytics_first_touch"
      );

    if (storedAttribution) {
      try {
        attribution =
          JSON.parse(
            storedAttribution
          ) as Record<
            string,
            unknown
          >;
      } catch {
        attribution = {};
      }
    }

    const value = (
      key: string
    ) =>
      typeof attribution[
        key
      ] === "string"
        ? attribution[
            key
          ]
        : null;

    void fetch(
      "/api/analytics/visit",
      {
        method:
          "POST",

        headers: {
          "Content-Type":
            "application/json",
        },

        body:
          JSON.stringify({
            sessionId,

            path:
              `/quote-funnel/${step}`,

            referrer:
              document.referrer ||
              null,

            utmSource:
              value(
                "utmSource"
              ),

            utmMedium:
              value(
                "utmMedium"
              ),

            utmCampaign:
              value(
                "utmCampaign"
              ),

            utmTerm:
              value(
                "utmTerm"
              ),

            utmContent:
              value(
                "utmContent"
              ),

            gclid:
              value(
                "gclid"
              ),

            fbclid:
              value(
                "fbclid"
              ),

            msclkid:
              value(
                "msclkid"
              ),
          }),
      }
    )
      .then(
        (response) => {
          if (
            response.ok
          ) {
            window.sessionStorage.setItem(
              trackedStepKey,
              "1"
            );
          }
        }
      )
      .catch(() => {
        /*
          Analytics must never interrupt
          the quotation workflow.
        */
      });
  }, [step]);

  const sourceAndTargetAreSame =
    sourceLanguage !== "" &&
    sourceLanguage === targetLanguage;

  useEffect(() => {
    let active = true;

    async function loadPricingOptions() {
      try {
        const response =
          await fetch(
            "/api/pricing/options",
            {
              method: "GET",
              cache: "no-store",
            }
          );


        const data =
          await response.json();


        if (
          !response.ok ||
          !data.ok
        ) {
          throw new Error(
            data.message ||
              "Unable to load quotation options."
          );
        }


        if (!active) {
          return;
        }


        setPricingOptions({
          languages:
            data.languages ??
            [],

          services:
            data.services ??
            [],
        });

        setPricingOptionsError("");

      } catch (error) {
        if (!active) {
          return;
        }


        setPricingOptionsError(
          error instanceof Error
            ? error.message
            : "Unable to load quotation options."
        );
      }
    }


    loadPricingOptions();


    return () => {
      active = false;
    };
  }, []);

useEffect(() => {
if (!pricingOptions) {
return;
}

const priceGuideServices =
  pricingOptions.services;

const controller =
  new AbortController();

async function loadPriceGuide() {
      setPriceGuideLoading(true);
      setPriceGuideError("");

      try {
    const results =
      await Promise.all(
        priceGuideServices.map(
          async (
            service
          ) => {
                const currentDocumentType =
                  service.name;

                const response =
                  await fetch(
                    "/api/pricing/quote",
                    {
                      method:
                        "POST",

                      headers: {
                        "Content-Type":
                          "application/json",
                      },

                      body:
                        JSON.stringify({
                          sourceLanguage:
                            priceGuideLanguage,
                          targetLanguage:
                            "English",
                          documentType:
                            currentDocumentType,
                          turnaround:
                            "Standard",
                        }),

                      signal:
                        controller.signal,

                      cache:
                        "no-store",
                    }
                  );

                const data =
                  await response.json();

                if (
                  !response.ok ||
                  !data.ok
                ) {
                  throw new Error(
                    data.message ||
                      "Unable to load indicative prices."
                  );
                }

                return {
                  documentType:
                    currentDocumentType,

                  requiresManualReview:
                    Boolean(
                      data.requiresManualReview
                    ),

                  amount:
                    data.amount != null
                      ? Number(
                          data.amount
                        )
                      : null,
                };
              }
            )
          );

        setPriceGuide(
          results.filter(
            (item) =>
              !item.requiresManualReview &&
              item.amount != null
          )
        );

      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name ===
            "AbortError"
        ) {
          return;
        }

        setPriceGuide([]);

        setPriceGuideError(
          error instanceof Error
            ? error.message
            : "Unable to load indicative prices."
        );

      } finally {
        if (
          !controller.signal.aborted
        ) {
          setPriceGuideLoading(
            false
          );
        }
      }
    }

    loadPriceGuide();

    return () => {
      controller.abort();
    };
  }, [
    priceGuideLanguage,
    pricingOptions,
  ]);

  useEffect(() => {
    if (
      !sourceLanguage ||
      !targetLanguage ||
      !documentType ||
      !turnaround ||
      sourceAndTargetAreSame
    ) {
      setQuotePreview({
        loading: false,
        requiresManualReview: false,
        amount: null,
        currency: "GBP",
      });

      return;
    }


    if (
      multipleDocumentsRequireManualReview
    ) {
      setQuotePreview({
        loading: false,
        requiresManualReview: true,
        amount: null,
        currency: "GBP",
      });

      return;
    }

    const controller =
      new AbortController();


    async function loadQuote() {
      setQuotePreview(
        (current) => ({
          ...current,
          loading: true,
        })
      );


      try {
        const response =
          await fetch(
            "/api/pricing/quote",
            {
              method: "POST",

              headers: {
                "Content-Type":
                  "application/json",
              },

              body:
                JSON.stringify({
                  sourceLanguage,
                  targetLanguage,
                  documentType,
                  turnaround,
                }),

              signal:
                controller.signal,

              cache:
                "no-store",
            }
          );


        const data =
          await response.json();


        if (
          !response.ok ||
          !data.ok
        ) {
          throw new Error(
            data.message ||
              "Unable to calculate quotation."
          );
        }


        setQuotePreview({
          loading: false,

          requiresManualReview:
            Boolean(
              data.requiresManualReview
            ),

          amount:
            data.amount != null
              ? Number(
                  data.amount
                )
              : null,

          currency:
            data.currency ||
            "GBP",
        });

      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name ===
            "AbortError"
        ) {
          return;
        }


        console.error(
          "Quote preview failed:",
          error
        );


        setQuotePreview({
          loading: false,
          requiresManualReview: false,
          amount: null,
          currency: "GBP",
        });
      }
    }


    loadQuote();


    return () => {
      controller.abort();
    };
  }, [
    sourceLanguage,
    targetLanguage,
    documentType,
    turnaround,
    sourceAndTargetAreSame,
    multipleDocumentsRequireManualReview,
  ]);

  const canSubmit = useMemo(() => {
    return (
      (
        isMediaService
          ? hasMediaSource &&
            hasMediaOutput
          : documentItems.some(
              (item) => item.file !== null
            )
      ) &&
      fullName.trim() !== "" &&
      email.trim() !== "" &&
      emailVerified &&
      emailVerificationId !== "" &&
      sourceLanguage !== "" &&
      targetLanguage !== "" &&
      documentType !== "" &&
      purpose !== "" &&
      turnaround !== "" &&
      !sourceAndTargetAreSame &&
      authorised &&
      authenticityAccepted &&
      termsAccepted
    );
  }, [
    documentItems,
    fullName,
    email,
    emailVerified,
    emailVerificationId,
    sourceLanguage,
    targetLanguage,
    documentType,
    purpose,
    turnaround,
    sourceAndTargetAreSame,
    authorised,
    authenticityAccepted,
    termsAccepted,
    isMediaService,
    hasMediaSource,
    hasMediaOutput,
  ]);

  function goTo(nextStep: Step) {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function restart() {
    setStep("upload");
    setDocumentItems([
      {
        id: "document-1",
        file: null,
        documentType: "",
        label: "",
        pageCount: "",
      },
    ]);
    setSourceLanguage("");
    setTargetLanguage("English");
    setDocumentType("");
    setPurpose("");
    setTurnaround("Standard");
    setFullName("");
    setEmail("");
    setTelephone("");
    setEmailVerificationId("");
    setEmailVerificationCode("");
    setEmailVerified(false);
    setEmailVerificationSending(false);
    setEmailVerificationChecking(false);
    setEmailVerificationMessage("");
    setEmailVerificationError("");
    setMediaItems([
      {
        id: "media-1",
        file: null,
      },
    ]);
    setMediaExternalUrl("");
    setMediaOutputOptions([]);
    setMediaNotes("");
    setAuthorised(false);
    setAuthenticityAccepted(false);
    setTermsAccepted(false);
    setSubmitting(false);
    setSubmissionError("");
    setResult(null);
  }

  async function sendEmailVerification() {
    const normalisedEmail =
      email
        .trim()
        .toLowerCase();

    if (!normalisedEmail) {
      setEmailVerificationError(
        "Please enter your email address."
      );

      return;
    }

    setEmailVerificationSending(
      true
    );
    setEmailVerificationError("");
    setEmailVerificationMessage("");
    setEmailVerified(false);
    setEmailVerificationCode("");

    try {
      const response =
        await fetch(
          "/api/email-verification/send",
          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            body:
              JSON.stringify({
                email:
                  normalisedEmail,
              }),
          }
        );

      const data =
        await response.json();

      if (
        !response.ok ||
        !data.ok ||
        !data.verificationId
      ) {
        throw new Error(
          data.message ||
            "Unable to send verification code."
        );
      }

      setEmail(
        normalisedEmail
      );

      setEmailVerificationId(
        data.verificationId
      );

      setEmailVerificationMessage(
        "A six-digit verification code has been sent to your email address."
      );

    } catch (error) {
      setEmailVerificationId("");

      setEmailVerificationError(
        error instanceof Error
          ? error.message
          : "Unable to send verification code."
      );

    } finally {
      setEmailVerificationSending(
        false
      );
    }
  }

  async function verifyEmailCode() {
    if (
      !emailVerificationId
    ) {
      setEmailVerificationError(
        "Please request a verification code first."
      );

      return;
    }

    if (
      !/^\d{6}$/.test(
        emailVerificationCode
      )
    ) {
      setEmailVerificationError(
        "Please enter the six-digit verification code."
      );

      return;
    }

    setEmailVerificationChecking(
      true
    );
    setEmailVerificationError("");
    setEmailVerificationMessage("");

    try {
      const response =
        await fetch(
          "/api/email-verification/verify",
          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            body:
              JSON.stringify({
                verificationId:
                  emailVerificationId,

                email:
                  email
                    .trim()
                    .toLowerCase(),

                code:
                  emailVerificationCode,
              }),
          }
        );

      const data =
        await response.json();

      if (
        !response.ok ||
        !data.ok ||
        !data.verified
      ) {
        throw new Error(
          data.message ||
            "Unable to verify email address."
        );
      }

      setEmailVerified(true);

      setEmailVerificationMessage(
        "Email address verified successfully."
      );

    } catch (error) {
      setEmailVerified(false);

      setEmailVerificationError(
        error instanceof Error
          ? error.message
          : "Unable to verify email address."
      );

    } finally {
      setEmailVerificationChecking(
        false
      );
    }
  }

  function toggleMediaOutputOption(
    option: string
  ) {
    setMediaOutputOptions(
      (current) =>
        current.includes(option)
          ? current.filter(
              (item) =>
                item !== option
            )
          : [
              ...current,
              option,
            ]
    );
  }

  async function uploadMediaFile(
    selectedFile: File
  ) {
    if (
      selectedFile.size >
      50 * 1024 * 1024
    ) {
      throw new Error(
        "Files larger than 50 MB must be provided using a secure external file-sharing link."
      );
    }

    const prepareResponse =
      await fetch(
        "/api/enquiries/media-upload",
        {
          method:
            "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body:
            JSON.stringify({
              filename:
                selectedFile.name,

              mimeType:
                selectedFile.type,

              fileSize:
                selectedFile.size,
            }),
        }
      );

    const prepareData =
      await prepareResponse.json();

    if (
      !prepareResponse.ok ||
      !prepareData.ok ||
      !prepareData.path ||
      !prepareData.token
    ) {
      throw new Error(
        prepareData.message ||
          "Unable to prepare secure media upload."
      );
    }

    const supabase =
      createClient();

    const {
      error: uploadError,
    } =
      await supabase.storage
        .from(
          "temporary-enquiries"
        )
        .uploadToSignedUrl(
          prepareData.path,
          prepareData.token,
          selectedFile,
          {
            contentType:
              selectedFile.type,
          }
        );

    if (uploadError) {
      throw new Error(
        "Unable to upload the audio or video file."
      );
    }

    return {
      path:
        prepareData.path,

      originalFilename:
        selectedFile.name,

      mimeType:
        selectedFile.type,

      fileSize:
        selectedFile.size,
    };
  }

  async function submitEnquiry() {
    if (!canSubmit) {
      return;
    }

    const selectedDocuments =
      documentItems.filter(
        (item): item is DocumentItem & { file: File } =>
          item.file instanceof File
      );

    const selectedMediaItems =
      mediaItems.filter(
        (item): item is MediaItem & { file: File } =>
          item.file instanceof File
      );

    if (
      !isMediaService &&
      selectedDocuments.length === 0
    ) {
      return;
    }

    if (
      isMediaService &&
      selectedMediaItems.length === 0 &&
      mediaExternalUrl.trim() === ""
    ) {
      return;
    }

    setSubmitting(true);
    setSubmissionError("");

    try {
      const uploadedMedia: Array<{
        path: string;
        originalFilename: string;
        mimeType: string;
        fileSize: number;
      }> = [];

      if (isMediaService) {
        for (const item of selectedMediaItems) {
          uploadedMedia.push(
            await uploadMediaFile(item.file)
          );
        }
      }

      const formData =
        new FormData();

      if (!isMediaService) {
        /*
          Each document is prepared in the browser (photo metadata
          removed, size reduced) and uploaded directly to secure
          storage, two at a time. Only the storage references are
          sent with the enquiry.
        */
        const documentUploads: Array<{
          path: string;
          originalFilename: string;
          mimeType: string;
          fileSize: number;
        } | null> = selectedDocuments.map(() => null);

        const failedNames: string[] = [];
        let finishedCount = 0;

        setUploadStatus(
          `Uploading documents 0 of ${selectedDocuments.length}...`
        );

        await runWithConcurrency(
          selectedDocuments,
          2,
          async (item, index) => {
            try {
              const prepared =
                await prepareUploadFile(item.file);

              const { path } =
                await uploadFileWithSignedUrl({
                  prepareUrl:
                    "/api/enquiries/document-upload",
                  bucket:
                    "temporary-enquiries",
                  file: prepared,
                });

              documentUploads[index] = {
                path,
                originalFilename:
                  prepared.name,
                mimeType:
                  prepared.type,
                fileSize:
                  prepared.size,
              };
            } catch (error) {
              failedNames.push(
                error instanceof Error
                  ? error.message
                  : `"${item.file.name}" could not be uploaded.`
              );
            } finally {
              finishedCount += 1;
              setUploadStatus(
                `Uploading documents ${finishedCount} of ${selectedDocuments.length}...`
              );
            }
          }
        );

        if (failedNames.length > 0) {
          throw new Error(
            failedNames.length === 1
              ? failedNames[0]
              : `${failedNames.length} documents could not be uploaded. ${failedNames[0]}`
          );
        }

        setUploadStatus("Submitting enquiry...");

        formData.append(
          "documentUploads",
          JSON.stringify(documentUploads)
        );

        formData.append(
          "documentItems",
          JSON.stringify(
            selectedDocuments.map(
              (item) => ({
                documentType:
                  item.documentType.trim(),
                label:
                  item.label.trim(),
                pageCount:
                  item.pageCount.trim(),
              })
            )
          )
        );
      }

      formData.append(
        "fullName",
        fullName.trim()
      );
      formData.append(
        "email",
        email.trim()
      );

      formData.append(
        "emailVerificationId",
        emailVerificationId
      );

      formData.append(
        "telephone",
        telephone.trim()
      );
      formData.append(
        "sourceLanguage",
        sourceLanguage
      );
      formData.append(
        "targetLanguage",
        targetLanguage
      );
      formData.append(
        "documentType",
        documentType
      );
      formData.append(
        "purpose",
        purpose
      );
      formData.append(
        "turnaround",
        turnaround
      );

      if (isMediaService) {
        formData.append(
          "mediaExternalUrl",
          mediaExternalUrl.trim()
        );

        formData.append(
          "mediaOutputOptions",
          JSON.stringify(
            mediaOutputOptions
          )
        );

        formData.append(
          "mediaNotes",
          mediaNotes.trim()
        );

        formData.append(
          "mediaItems",
          JSON.stringify(
            uploadedMedia
          )
        );
      }


      /*
        Attach first-touch marketing attribution
        to the enquiry.

        These values are collected by
        AnalyticsTracker and remain associated
        with the current browser-tab session.
      */

      const attributionSessionId =
        window.sessionStorage.getItem(
          "gth_analytics_session_id"
        );

      if (attributionSessionId) {
        formData.append(
          "attributionSessionId",
          attributionSessionId
        );
      }


      const storedAttribution =
        window.sessionStorage.getItem(
          "gth_analytics_first_touch"
        );

      if (storedAttribution) {
        try {
          const attribution =
            JSON.parse(
              storedAttribution
            ) as Record<
              string,
              unknown
            >;

          const appendAttribution = (
            formKey: string,
            value: unknown
          ) => {
            if (
              typeof value === "string" &&
              value.trim() !== ""
            ) {
              formData.append(
                formKey,
                value.trim()
              );
            }
          };

          appendAttribution(
            "utmSource",
            attribution.utmSource
          );

          appendAttribution(
            "utmMedium",
            attribution.utmMedium
          );

          appendAttribution(
            "utmCampaign",
            attribution.utmCampaign
          );

          appendAttribution(
            "utmTerm",
            attribution.utmTerm
          );

          appendAttribution(
            "utmContent",
            attribution.utmContent
          );

          appendAttribution(
            "gclid",
            attribution.gclid
          );

          appendAttribution(
            "fbclid",
            attribution.fbclid
          );

          appendAttribution(
            "msclkid",
            attribution.msclkid
          );

        } catch {
          /*
            Attribution must never prevent
            submission of a customer enquiry.
          */
        }
      }


      try {
        const adsConsent = window.localStorage.getItem("gth-google-consent");
        if (adsConsent === "accepted" || adsConsent === "rejected") {
          formData.append("googleAdsConsent", adsConsent);
        }
      } catch { /* Missing browser storage means no advertising consent. */ }

      const response = await fetch(
        "/api/enquiries",
        {
          method: "POST",
          body: formData,
        }
      );

      const data =
        await readJsonResponse<SubmissionResult>(
          response
        );

      if (!response.ok || !data.ok) {
        throw new Error(
          data.message ||
            "Unable to submit your translation enquiry."
        );
      }

      if (typeof window.gtag === "function") {
        window.gtag("event", "conversion", {
          send_to:
            "AW-18438745253/_IkMCI700_EcEKXZo9hE",
          value: 1.0,
          currency: "GBP",
        });
      }

      setResult(data);
      goTo("result");

    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to submit your translation enquiry.";

      setSubmissionError(message);
    } finally {
      setSubmitting(false);
      setUploadStatus("");
    }
  }

  async function proceedToPayment() {
    if (!result?.enquiryId) return;

    try {
      setSubmitting(true);
      setSubmissionError("");

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          enquiryId: result.enquiryId,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok || !data.checkoutUrl) {
        throw new Error(
          data.message || "Unable to open secure payment."
        );
      }

      window.location.href = data.checkoutUrl;
    } catch (error) {
      setSubmissionError(
        error instanceof Error
          ? error.message
          : "Unable to open secure payment."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (

    <main className="min-h-screen bg-[#f6f9f7] text-[#13201a]">
      <script
        dangerouslySetInnerHTML={{
          __html: `
            (function () {
              var messages = [];

              function addMessage(message) {
                messages.push(String(message));

                var debug =
                  document.getElementById(
                    "iphone-js-debug"
                  );

                if (debug) {
                  debug.textContent =
                    "iPhone debug: " +
                    messages.join(" | ");
                }
              }

              window.addEventListener(
                "error",
                function (event) {
                  var target =
                    event.target;

                  if (
                    target &&
                    target !== window &&
                    target.src
                  ) {
                    addMessage(
                      "RESOURCE ERROR: " +
                      target.src
                    );

                    return;
                  }

                  addMessage(
                    "JS ERROR: " +
                    (
                      event.message ||
                      "unknown"
                    ) +
                    " @ " +
                    (
                      event.filename ||
                      "unknown"
                    ) +
                    ":" +
                    (
                      event.lineno ||
                      0
                    )
                  );
                },
                true
              );

              window.addEventListener(
                "unhandledrejection",
                function (event) {
                  var reason =
                    event.reason;

                  addMessage(
                    "PROMISE ERROR: " +
                    (
                      reason &&
                      reason.message
                        ? reason.message
                        : String(reason)
                    )
                  );
                }
              );

              window.addEventListener(
                "load",
                function () {
                  var nextScripts =
                    document.querySelectorAll(
                      'script[src*="/_next/"]'
                    );

                  addMessage(
                    "RAW JS ACTIVE"
                  );

                  addMessage(
                    "NEXT SCRIPTS: " +
                    nextScripts.length
                  );

                  setTimeout(
                    function () {
                      var button =
                        Array.from(
                          document.querySelectorAll(
                            "button"
                          )
                        ).find(
                          function (item) {
                            return (
                              item.textContent ||
                              ""
                            ).indexOf(
                              "Continue with Document"
                            ) >= 0;
                          }
                        );

                      addMessage(
                        button
                          ? "BUTTON FOUND"
                          : "BUTTON NOT FOUND"
                      );
                    },
                    1000
                  );
                }
              );
            })();
          `,
        }}
      />
      <header className="border-b border-[#dfe8e2] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <a href="/" className="font-bold tracking-wide text-[#087f5b]">
            GLOBAL TRANSLATION HUB
          </a>

          <a
            href="/"
            className="text-sm font-medium text-[#536259] hover:text-[#087f5b]"
          >
            Return to Home
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-8 md:py-14">
        <div className="mb-5 md:mb-10">
          <div className="hidden text-sm font-semibold uppercase tracking-[0.18em] text-[#087f5b] md:block">
            Certified Document Translation
          </div>

          <h1 className="text-2xl font-bold tracking-tight md:mt-3 md:text-4xl">
            Get a Translation Quote
          </h1>

          <p className="mt-2 text-sm font-medium text-[#607067] md:hidden">
            No payment required.
          </p>

          <p className="mt-4 hidden max-w-2xl leading-7 text-[#607067] md:block">
            Tell us what you need translated. No payment is required to
            request a quote.
          </p>
        </div>

        {(() => {
          const progressStep =
            step === "upload" || step === "language"
              ? 1
              : step === "document" || step === "purpose"
                ? 2
                : step === "turnaround" || step === "contact"
                  ? 3
                  : 4;

          const progressLabel =
            progressStep === 1
              ? "Document"
              : progressStep === 2
                ? "Details"
                : progressStep === 3
                  ? "Quote"
                  : "Review";

          return (
            <>
              <div className="mb-4 flex items-center justify-between text-sm font-semibold">
                <span className="text-[#607067]">
                  Step {progressStep} of 4
                </span>

                <span className="text-[#087f5b]">
                  {progressLabel}
                </span>
              </div>

              <div className="mb-8 flex gap-2">
                {[1, 2, 3, 4].map((item) => (
                  <div
                    key={item}
                    className={`h-2 flex-1 rounded-full ${
                      progressStep >= item
                        ? "bg-[#087f5b]"
                        : "bg-[#dfe8e2]"
                    }`}
                  />
                ))}
              </div>
            </>
          );
        })()}

        <section className="rounded-3xl border border-[#dfe8e2] bg-white p-4 shadow-sm md:p-10">
          {step === "upload" && (
            <>
              <h2 className="hidden text-2xl font-bold md:block">
                What would you like us to translate?
              </h2>

              <p className="mt-3 hidden leading-7 text-[#607067] md:block">
                Upload your document to start your quotation, or continue
                with an audio or video translation enquiry.
              </p>

              <div className="mt-8 hidden rounded-2xl border border-[#b9d8c7] bg-[#f1f8f4] p-6 md:block">
                <div className="hidden text-sm font-semibold uppercase tracking-[0.14em] text-[#087f5b] md:block">
                  Indicative Standard Prices
                </div>

                <h3 className="text-xl font-bold md:mt-2">
                  Check the price before uploading
                </h3>

                <p className="mt-2 leading-7 text-[#607067]">
                  Choose a language pair to view indicative prices for common
                  documents with Standard turnaround.
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {(pricingOptions?.languages
                    .map(
                      (language) =>
                        language.name
                    )
                    .filter(
                      (language) =>
                        language !==
                        "English"
                    ) ?? [
                      "Russian",
                      "Tajik",
                      "Chinese",
                    ]).map(
                    (language) => (
                      <button
                        key={language}
                        type="button"
                        onClick={() => {
                          setPriceGuideLanguage(
                            language
                          );
                          setSourceLanguage(
                            language
                          );
                          setTargetLanguage(
                            "English"
                          );
                        }}
                        className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                          priceGuideLanguage ===
                          language
                            ? "border-[#087f5b] bg-[#087f5b] text-white"
                            : "border-[#b9d8c7] bg-white text-[#315244] hover:border-[#087f5b]"
                        }`}
                      >
                        {language} → English
                      </button>
                    )
                  )}
                </div>

                <div className="mt-6 overflow-hidden rounded-xl border border-[#dce6df] bg-white">
                  {priceGuideLoading ? (
                    <div className="px-5 py-6 text-sm font-medium text-[#607067]">
                      Loading prices...
                    </div>
                  ) : priceGuideError ? (
                    <div className="px-5 py-6 text-sm font-medium text-[#9a3f2f]">
                      {priceGuideError}
                    </div>
                  ) : priceGuide.length ===
                    0 ? (
                    <div className="px-5 py-6 text-sm font-medium text-[#607067]">
                      No standard prices are currently configured for this language pair.
                    </div>
                  ) : (
                    priceGuide.map(
                      (
                        item,
                        index
                      ) => (
                        <div
                          key={
                            item.documentType
                          }
                          className={`flex items-center justify-between gap-5 px-5 py-4 ${
                            index !==
                            priceGuide.length -
                              1
                              ? "border-b border-[#edf1ee]"
                              : ""
                          }`}
                        >
                          <span className="font-medium">
                            {
                              item.documentType
                            }
                          </span>

                          <strong className="text-right text-[#087f5b]">
                            {item.amount != null
                              ? formatPrice(
                                  item.amount
                                )
                              : ""}
                          </strong>
                        </div>
                      )
                    )
                  )}
                </div>

                <p className="mt-4 text-sm leading-6 text-[#65736b]">
                  Indicative prices are based on one standard document and
                  Standard turnaround. Final pricing may vary depending on
                  document complexity, length and service requirements.
                </p>
              </div>

              <div className="mt-0 rounded-2xl border border-[#dce6df] bg-white p-4 md:mt-6 md:p-6">
                <div className="hidden text-sm font-semibold uppercase tracking-[0.14em] text-[#087f5b] md:block">
                  Document Translation
                </div>

                <h3 className="text-xl font-bold md:mt-2">
                  Upload your document
                </h3>

                <p className="mt-2 text-sm leading-6 text-[#607067] md:hidden">
                  PDF, JPG, JPEG or PNG. Clear scans and photographs accepted.
                </p>

                <p className="mt-2 hidden leading-7 text-[#607067] md:block">
                  Upload a PDF, scan or clear photograph of the document you
                  require us to translate.
                </p>


                <div className="mt-5 space-y-4 md:mt-6 md:space-y-5">
                  {documentItems.map(
                    (item, index) => (
                      <div
                        key={item.id}
                        className="p-0 md:rounded-2xl md:border md:border-[#dce6df] md:bg-[#f8fbf9] md:p-5"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="font-semibold text-[#173025]">
                            Document {index + 1}
                          </div>

                          {documentItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                removeDocumentItem(
                                  item.id
                                )
                              }
                              className="text-sm font-semibold text-[#9a3f2f] hover:underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>

                        <div className="mt-3 rounded-xl border-2 border-dashed border-[#bed2c5] bg-white p-3 md:mt-4 md:p-6">
                          <input
                            type="file"
                            multiple
                            accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,image/webp,.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp"
                            data-document-id={item.id}
                            data-document-file-input="true"
                            onChange={(event) => {
                              handleDocumentFiles(
                                item.id,
                                event.currentTarget.files
                              );
                            }}
                            className="block w-full text-sm text-[#173025] file:mr-4 file:rounded-lg file:border-0 file:bg-[#087f5b] file:px-4 file:py-2 file:font-semibold file:text-white"
                          />


                          <div className="mt-3 font-semibold text-[#173025]">
                            {item.file
                              ? item.file.name
                              : "No file selected"}
                          </div>

                          <p className="mt-2 hidden text-sm text-[#69766f] md:block">
                            PDF, JPG, JPEG or PNG. Maximum file size: 15 MB per file. Photo location and other metadata are removed automatically.
                          </p>
                        </div>

                        <div className="mt-4 hidden gap-4 md:grid md:grid-cols-2">
                          <div>
                            <label className="mb-2 block text-sm font-semibold">
                              Document Type
                            </label>

                            <select
                              value={item.documentType}
                              onChange={(event) =>
                                updateDocumentType(
                                  item.id,
                                  event.target.value
                                )
                              }
                              className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                            >
                              <option value="">
                                Optional
                              </option>

                              {availableDocumentTypes
                                .filter(
                                  (name) =>
                                    name !==
                                    "Audio / Video Translation"
                                )
                                .map((name) => (
                                  <option
                                    key={name}
                                    value={name}
                                  >
                                    {name}
                                  </option>
                                ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-2 block text-sm font-semibold">
                              Number of Pages
                            </label>

                            <input
                              type="number"
                              min="1"
                              value={item.pageCount}
                              onChange={(event) =>
                                updateDocumentPageCount(
                                  item.id,
                                  event.target.value
                                )
                              }
                              placeholder="Optional"
                              className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                            />
                          </div>
                        </div>

                        <div className="mt-4 hidden md:block">
                          <label className="mb-2 block text-sm font-semibold">
                            Description / Notes
                          </label>

                          <input
                            type="text"
                            value={item.label}
                            onChange={(event) =>
                              updateDocumentLabel(
                                item.id,
                                event.target.value
                              )
                            }
                            placeholder="Optional, e.g. passport visa pages"
                            className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                          />
                        </div>
                      </div>
                    )
                  )}

                  <button
                    type="button"
                    onClick={addDocumentItem}
                    className="w-full rounded-lg border border-[#087f5b] bg-white px-5 py-3 font-semibold text-[#087f5b] hover:bg-[#eef8f2] md:w-auto"
                  >
                    + Add another document
                  </button>
                </div>

                <button
                  type="button"
                  disabled={
                    !documentItems.some(
                      (item) => item.file !== null
                    )
                  }
                  onClick={() =>
                    goTo("language")
                  }
                  className="mt-4 w-full rounded-lg bg-[#087f5b] px-6 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 md:mt-6 md:w-auto"
                >
                  Continue with Document
                </button>
              </div>


              <div className="my-7 flex items-center gap-4">
                <div className="h-px flex-1 bg-[#dce6df]" />

                <span className="text-sm font-semibold uppercase tracking-[0.14em] text-[#7a8780]">
                  Or
                </span>

                <div className="h-px flex-1 bg-[#dce6df]" />
              </div>


              <div className="rounded-2xl border border-[#b9d8c7] bg-[#f1f8f4] p-6">
                <div className="hidden text-sm font-semibold uppercase tracking-[0.14em] text-[#087f5b] md:block">
                  Audio & Video Translation
                </div>

                <h3 className="text-lg font-bold md:mt-2 md:text-xl">
                  Translate audio or video
                  <span className="hidden md:inline"> content</span>
                </h3>

                <p className="mt-2 text-sm leading-5 text-[#607067] md:hidden">
                  Upload files up to 50 MB, or provide a secure link for larger files.
                </p>

                <div className="hidden md:block">
                  <p className="mt-3 leading-7 text-[#607067]">
                    We can translate audio and video content and provide a
                    written transcript and translation, certified written
                    translation, subtitles, or translation for voiceover and
                    audio overlay.
                  </p>

                  <p className="mt-3 leading-7 text-[#607067]">
                    Files up to 50 MB may be uploaded securely through the
                    website. For larger files, you can provide a secure Google
                    Drive, Dropbox, OneDrive or WeTransfer link.
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-xs md:mt-5 md:gap-2 md:text-sm">
                  {[
                    "Transcript & Translation",
                    "Certified Written Translation",
                    "Subtitles",
                    "Voiceover / Overlay",
                  ].map(
                    (item) => (
                      <span
                        key={item}
                        className="rounded-full border border-[#cfe4d8] bg-white px-2.5 py-1.5 leading-4 text-[#315244] md:px-3 md:py-2"
                      >
                        {item}
                      </span>
                    )
                  )}
                </div>

                <p className="mt-3 text-xs font-medium text-[#536259] md:mt-5 md:text-sm">
                  Audio and video services are reviewed and quoted
                  individually.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setDocumentItems([
                      {
                        id: "document-1",
                        file: null,
                        documentType: "",
                        label: "",
                        pageCount: "",
                      },
                    ]);

                    setDocumentType(
                      "Audio / Video Translation"
                    );

                    goTo(
                      "language"
                    );
                  }}
                  className="mt-4 w-full rounded-lg bg-[#087f5b] px-5 py-3 font-semibold text-white transition hover:bg-[#066a4c] md:mt-6 md:w-auto md:px-6"
                >
                  Continue with Audio / Video
                </button>
              </div>
            </>
          )}

          {step === "language" && (
            <>
              <h2 className="text-2xl font-bold">Language details</h2>

              <p className="mt-3 text-[#607067]">
                {isMediaService
                  ? "What language is spoken in the source audio or video?"
                  : "What language is the source document written in?"}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2 sm:mt-6 sm:gap-3">
                {[
                  ...(
                    pricingOptions?.languages.map(
                      (language) =>
                        language.name
                    ) ??
                    languages.filter(
                      (language) =>
                        language !== "Other" &&
                        language !== "Not sure"
                    )
                  ),

                  "Other",
                  "Not sure",
                ].map((language) => (
                  <button
                    key={language}

                    onClick={() => setSourceLanguage(language)}
                    className={`min-h-14 rounded-xl border px-4 py-3 text-left text-sm font-medium leading-5 sm:min-h-0 sm:px-5 sm:py-4 sm:text-base ${
                      sourceLanguage === language
                        ? "border-[#087f5b] bg-[#eef8f2] text-[#087f5b]"
                        : "border-[#dce6df] hover:border-[#9db9a8]"
                    }`}
                  >
                    {language}
                  </button>
                ))}
              </div>

              <div className="mt-8">
                <label className="mb-2 block font-semibold">
                  Translate into
                </label>

                <select
                  value={targetLanguage}
                  onChange={(event) =>
                    setTargetLanguage(event.target.value)
                  }
                  className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-4 outline-none focus:border-[#087f5b]"
                >
                  {(
                    pricingOptions?.languages.map(
                      (language) =>
                        language.name
                    ) ??
                    targetLanguages
                  ).map((language) => (
                    <option key={language}>{language}</option>
                  ))}
                </select>
              </div>

              {sourceAndTargetAreSame && (
                <p className="mt-4 rounded-xl bg-[#fff3f0] px-4 py-3 text-sm font-medium text-[#9a3f2f]">
                  Source and target languages must be different.
                </p>
              )}

              <div className="mt-5 flex gap-3 md:mt-8">
                <button
                  onClick={() => goTo("upload")}
                  className="flex-1 rounded-lg border border-[#cbd7cf] px-5 py-3 font-semibold md:flex-none md:px-6"
                >
                  Back
                </button>

                <button
                  disabled={
                    !sourceLanguage ||
                    sourceAndTargetAreSame
                  }
                  onClick={() => {
                    if (
                      documentType ===
                      "Audio / Video Translation"
                    ) {
                      goTo(
                        "document"
                      );

                      return;
                    }

                    goTo(
                      "document"
                    );
                  }}
                  className="flex-1 rounded-lg bg-[#087f5b] px-4 py-2.5 font-semibold text-white disabled:opacity-40 md:flex-none md:px-6 md:py-3"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {step === "document" && (
            <>
              <h2 className="text-xl font-bold md:text-2xl">
                {isMediaService
                  ? "Upload Audio / Video"
                  : "Document type"}
              </h2>
              {!isMediaService && (
                <div className="mt-4 grid grid-cols-2 gap-1.5 sm:mt-6 sm:gap-3">
                  {availableDocumentTypes.map((item) => (
                    <button
                      key={item}
                      onClick={() =>
                        setDocumentType(item)
                      }
                      className={`min-h-12 rounded-xl border px-3 py-2.5 text-left text-sm font-medium leading-5 sm:min-h-0 sm:px-5 sm:py-4 sm:text-base ${
                        documentType === item
                          ? "border-[#087f5b] bg-[#eef8f2] text-[#087f5b]"
                          : "border-[#dce6df] hover:border-[#9db9a8]"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
              {isMediaService && (
                <div className="mt-4 rounded-2xl border border-[#cfe4d8] bg-[#f8fbf9] p-4 md:mt-6 md:p-6">

                  <h3 className="text-lg font-bold md:text-xl">
                    Provide your audio or video file
                  </h3>

                  <p className="mt-2 text-sm leading-5 text-[#607067] md:leading-6">
                    Upload your audio or video file securely if it is up to 50 MB.
                    For larger files, provide a secure Google Drive, Dropbox,
                    OneDrive or WeTransfer link instead.
                  </p>

                  <div className="mt-4 space-y-3 md:mt-6 md:space-y-4">
                    <div className="hidden text-sm font-semibold md:block">
                      Audio / Video files
                    </div>

                    {mediaItems.map(
                      (item, index) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-[#d7e1da] bg-white p-3 md:p-4"
                        >
                          <div className="flex items-center justify-between gap-4">
                            <div className="text-sm font-semibold text-[#173025]">
                              Media file {index + 1}
                            </div>

                            {(item.file || mediaItems.length > 1) && (
                              <button
                                type="button"
                                onClick={() =>
                                  removeMediaItem(
                                    item.id
                                  )
                                }
                                className="text-sm font-semibold text-[#9a3f2f] hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </div>

                          <input
                            type="file"
                            multiple
                            accept=".mp3,.wav,.m4a,.aac,.mp4,.mov,.webm"
                            onChange={(event) => {
                              const selectedFiles =
                                Array.from(
                                  event.currentTarget.files ?? []
                                );

                              if (selectedFiles.length === 0) {
                                updateMediaFile(
                                  item.id,
                                  null
                                );
                                return;
                              }

                              setMediaItems(
                                (current) => {
                                  const currentIndex =
                                    current.findIndex(
                                      (currentItem) =>
                                        currentItem.id === item.id
                                    );

                                  if (currentIndex < 0) {
                                    return current;
                                  }

                                  const replacementItems =
                                    selectedFiles.map(
                                      (selectedFile, fileIndex) =>
                                        fileIndex === 0
                                          ? {
                                              ...current[currentIndex],
                                              file: selectedFile,
                                            }
                                          : {
                                              id: createClientId(),
                                              file: selectedFile,
                                            }
                                    );

                                  return [
                                    ...current.slice(0, currentIndex),
                                    ...replacementItems,
                                    ...current.slice(currentIndex + 1),
                                  ];
                                }
                              );


                            }}
                            className="mt-2 block w-full rounded-xl border border-[#d7e1da] bg-white p-2.5 md:mt-3 md:p-3"
                          />

                          {item.file && (
                            <div className="mt-2 text-sm text-[#607067]">
                              <strong>
                                {item.file.name}
                              </strong>
                              {" · "}
                              {(
                                item.file.size /
                                1024 /
                                1024
                              ).toFixed(2)}
                              {" MB"}
                            </div>
                          )}
                        </div>
                      )
                    )}

                    <button
                      type="button"
                      onClick={addMediaItem}
                      className="w-full rounded-lg border border-[#087f5b] bg-white px-5 py-3 font-semibold text-[#087f5b] hover:bg-[#eef8f2] md:w-auto"
                    >
                      + Add another audio / video file
                    </button>

                    <p className="text-xs leading-5 text-[#69766f]">
                      You can select several files at once. Maximum file size: 50 MB per file.
                    </p>
                  </div>


                  <div className="mt-6">
                    <label className="mb-2 block text-sm font-semibold">
                      Or provide a large-file link
                    </label>

                    <input
                      type="url"
                      value={
                        mediaExternalUrl
                      }
                      onChange={(event) =>
                        setMediaExternalUrl(
                          event.target.value
                        )
                      }
                      placeholder="Google Drive, Dropbox, OneDrive, WeTransfer..."
                      className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                    />

                    <p className="mt-2 text-xs leading-5 text-[#69766f]">
                      Please ensure that our review team can access
                      the file without requesting additional permission.
                    </p>
                  </div>


                  <div className="mt-7">
                    <div className="hidden text-sm font-semibold md:block">
                      Required Output
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">

                      {[
                        "Written transcript + translation",
                        "Certified written translation",
                        "Subtitles",
                        "Voiceover / translation overlay",
                        "Other / custom requirement",
                      ].map(
                        (option) => (
                          <label
                            key={option}
                            className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#dce6df] bg-white p-4"
                          >
                            <input
                              type="checkbox"
                              checked={
                                mediaOutputOptions.includes(
                                  option
                                )
                              }
                              onChange={() =>
                                toggleMediaOutputOption(
                                  option
                                )
                              }
                              className="mt-1"
                            />

                            <span className="text-sm font-medium">
                              {option}
                            </span>
                          </label>
                        )
                      )}

                    </div>
                  </div>


                  <div className="mt-6">
                    <label className="mb-2 block text-sm font-semibold">
                      Additional Requirements
                    </label>

                    <textarea
                      value={
                        mediaNotes
                      }
                      onChange={(event) =>
                        setMediaNotes(
                          event.target.value
                        )
                      }
                      rows={5}
                      placeholder="Describe the content, preferred format, timing requirements or any other relevant details."
                      className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                    />
                  </div>

                </div>
              )}

              <div className="mt-4 flex gap-2 md:mt-8 md:gap-3">
                <button
                  onClick={() => goTo("language")}
                  className="flex-1 rounded-lg border border-[#cbd7cf] px-4 py-2.5 font-semibold md:flex-none md:px-6 md:py-3"
                >
                  Back
                </button>

                <button
                  disabled={!documentType}
                  onClick={() => goTo("purpose")}
                  className="flex-1 rounded-lg bg-[#087f5b] px-4 py-2.5 font-semibold text-white disabled:opacity-40 md:flex-none md:px-6 md:py-3"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {step === "purpose" && (
            <>
              <h2 className="text-xl font-bold leading-6 md:text-2xl md:leading-normal">
                What will the translation be used for?
              </h2>

              <div className="mt-4 grid grid-cols-2 gap-1.5 sm:mt-6 sm:gap-3">
                {purposes.map((item) => (
                  <button
                    key={item}
                    onClick={() => setPurpose(item)}
                    className={`min-h-12 rounded-xl border px-3 py-2.5 text-left text-sm font-medium leading-5 sm:min-h-0 sm:px-5 sm:py-4 sm:text-base ${
                      purpose === item
                        ? "border-[#087f5b] bg-[#eef8f2] text-[#087f5b]"
                        : "border-[#dce6df] hover:border-[#9db9a8]"
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>

              <div className="mt-4 flex gap-2 md:mt-8 md:gap-3">
                <button
                  onClick={() => goTo("document")}
                  className="flex-1 rounded-lg border border-[#cbd7cf] px-4 py-2.5 font-semibold md:flex-none md:px-6 md:py-3"
                >
                  Back
                </button>

                <button
                  disabled={!purpose}
                  onClick={() => goTo("turnaround")}
                  className="flex-1 rounded-lg bg-[#087f5b] px-4 py-2.5 font-semibold text-white disabled:opacity-40 md:flex-none md:px-6 md:py-3"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {step === "turnaround" && (
            <>
              <h2 className="text-2xl font-bold">
                Turnaround
              </h2>


              <div className="mt-4 rounded-2xl border border-[#dce6df] bg-[#fafcfb] p-4 md:mt-5 md:p-5">

                <div className="text-sm text-[#65736b]">
                  Current quotation
                </div>


                {quotePreview.loading ? (
                  <div className="mt-2 font-semibold text-[#607067]">
                    Calculating...
                  </div>
                ) : quotePreview.requiresManualReview ? (
                  <div className="mt-2">

                    <div className="text-xl font-bold text-[#8a6418]">
                      Manual Review Required
                    </div>

                    <p className="mt-2 text-sm leading-6 text-[#69766f]">
                      {multipleDocumentsRequireManualReview
                        ? "We will review all uploaded documents and prepare a combined quotation before payment."
                        : "We will review the document and prepare a quotation before payment."}
                    </p>

                  </div>
                ) : quotePreview.amount != null ? (
                  <div className="mt-1 text-2xl font-bold text-[#087f5b] md:mt-2 md:text-3xl">
                    {formatPrice(
                      quotePreview.amount
                    )}
                  </div>
                ) : (
                  <div className="mt-2 text-sm text-[#69766f]">
                    Select the required turnaround option.
                  </div>
                )}

              </div>


              <div className="mt-4 space-y-2 md:mt-7 md:space-y-3">
                {turnaroundOptions.map((option) => (
                  <button
                    key={option}
                    onClick={() => setTurnaround(option)}
                    className={`w-full rounded-xl border p-4 text-left md:p-5 ${
                      turnaround === option
                        ? "border-[#087f5b] bg-[#eef8f2]"
                        : "border-[#dce6df]"
                    }`}
                  >
                    <div className="font-semibold">{option}</div>

                    <div className="mt-1 text-sm leading-5 text-[#65736b]">
                      {option === "Standard" &&
                        "Standard turnaround: up to 3 working days."}

                      {option === "Priority" &&
                        "Priority turnaround: approximately 1.5–2 working days, subject to capacity."}

                      {option === "Urgent" &&
                        "Urgent turnaround: within 1 working day, subject to availability and confirmation."}
                    </div>
                  </button>
                ))}
              </div>

              <div className="mt-5 flex gap-3 md:mt-8">
                <button
                  onClick={() => goTo("purpose")}
                  className="flex-1 rounded-lg border border-[#cbd7cf] px-5 py-3 font-semibold md:flex-none md:px-6"
                >
                  Back
                </button>

                <button
                  onClick={() => goTo("contact")}
                  className="flex-1 rounded-lg bg-[#087f5b] px-5 py-3 font-semibold text-white md:flex-none md:px-6"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {step === "contact" && (
            <>
              <h2 className="text-lg font-bold md:text-2xl">Your details</h2>

              <div className="mt-4 space-y-3 md:mt-7 md:space-y-5">
                <div>
                  <label className="mb-1 block text-sm font-semibold md:mb-2 md:text-base">
                    Full name
                  </label>

                  <input
                    value={fullName}
                    onChange={(event) =>
                      setFullName(event.target.value)
                    }
                    className="w-full rounded-xl border border-[#d7e1da] px-4 py-2.5 outline-none focus:border-[#087f5b] md:py-4"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold md:mb-2 md:text-base">
                    Email
                  </label>

                  <input
                    type="email"
                    value={email}
                    onChange={(event) => {
                      setEmail(
                        event.target.value
                      );

                      setEmailVerificationId("");
                      setEmailVerificationCode("");
                      setEmailVerified(false);
                      setEmailVerificationMessage("");
                      setEmailVerificationError("");
                    }}
                    disabled={
                      emailVerified
                    }
                    className="w-full rounded-xl border border-[#d7e1da] px-4 py-2.5 outline-none focus:border-[#087f5b] md:py-4"
                  />

                  {!emailVerified && (
                    <div className="mt-1.5 md:mt-3">
                      {!emailVerificationId ? (
                        <button
                          type="button"
                          disabled={
                            emailVerificationSending ||
                            !email.trim()
                          }
                          onClick={
                            sendEmailVerification
                          }
                          className="rounded-lg border border-[#087f5b] px-3.5 py-2 text-sm font-semibold text-[#087f5b] disabled:cursor-not-allowed disabled:opacity-40 md:px-5 md:py-3"
                        >
                          {emailVerificationSending
                            ? "Sending code..."
                            : "Verify Email"}
                        </button>
                      ) : (
                        <div className="rounded-xl border border-[#d7e1da] bg-[#f8fbf9] p-4">
                          <label className="mb-2 block text-sm font-semibold">
                            Verification Code
                          </label>

                          <div className="flex flex-col gap-3 sm:flex-row">
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={
                                emailVerificationCode
                              }
                              onChange={(event) =>
                                setEmailVerificationCode(
                                  event.target.value.replace(
                                    /\D/g,
                                    ""
                                  )
                                )
                              }
                              placeholder="6-digit code"
                              className="w-full rounded-xl border border-[#d7e1da] bg-white px-4 py-3 outline-none focus:border-[#087f5b]"
                            />

                            <button
                              type="button"
                              disabled={
                                emailVerificationChecking ||
                                emailVerificationCode.length !==
                                  6
                              }
                              onClick={
                                verifyEmailCode
                              }
                              className="shrink-0 rounded-lg bg-[#087f5b] px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {emailVerificationChecking
                                ? "Checking..."
                                : "Confirm Code"}
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={
                              emailVerificationSending
                            }
                            onClick={
                              sendEmailVerification
                            }
                            className="mt-3 text-sm font-semibold text-[#087f5b] hover:underline disabled:opacity-40"
                          >
                            Send another code
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {emailVerified && (
                    <div className="mt-3 flex items-center justify-between gap-4 rounded-xl bg-[#eaf8f0] px-4 py-3 text-sm font-semibold text-[#087f5b]">
                      <span>
                        Email verified
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setEmailVerified(false);
                          setEmailVerificationId("");
                          setEmailVerificationCode("");
                          setEmailVerificationMessage("");
                        }}
                        className="underline"
                      >
                        Change Email
                      </button>
                    </div>
                  )}

                  {emailVerificationMessage && (
                    <div className="mt-3 rounded-xl bg-[#eef8f2] px-4 py-3 text-sm text-[#087f5b]">
                      {emailVerificationMessage}
                    </div>
                  )}

                  {emailVerificationError && (
                    <div className="mt-3 rounded-xl bg-[#fff0ed] px-4 py-3 text-sm text-[#9a3f2f]">
                      {emailVerificationError}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold md:mb-2 md:text-base">
                    Telephone number
                  </label>

                  <input
                    value={telephone}
                    onChange={(event) =>
                      setTelephone(event.target.value)
                    }
                    className="w-full rounded-xl border border-[#d7e1da] px-4 py-2.5 outline-none focus:border-[#087f5b] md:py-4"
                  />
                </div>
              </div>

              <div className="mt-8 space-y-4 rounded-2xl bg-[#f7faf8] p-5 text-sm leading-6">
                <label className="flex gap-3">
                  <input
                    type="checkbox"
                    checked={authorised}
                    onChange={(event) =>
                      setAuthorised(event.target.checked)
                    }
                    className="mt-1"
                  />

                  <span>
                    I confirm that I am authorised to submit the uploaded
                    document for translation and processing.
                  </span>
                </label>

                <label className="flex gap-3">
                  <input
                    type="checkbox"
                    checked={authenticityAccepted}
                    onChange={(event) =>
                      setAuthenticityAccepted(event.target.checked)
                    }
                    className="mt-1"
                  />

                  <span>
                    I understand that GLOBAL TRANSLATION HUB does not verify
                    or certify the authenticity, validity or provenance of
                    the source document supplied.
                  </span>
                </label>

                <label className="flex gap-3">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(event) =>
                      setTermsAccepted(event.target.checked)
                    }
                    className="mt-1"
                  />

                  <span>
                    I have read and agree to the Terms & Conditions and
                    Privacy Notice.
                  </span>
                </label>
              </div>

              <div className="mt-5 flex gap-3 md:mt-8">
                <button
                  onClick={() => goTo("turnaround")}
                  className="flex-1 rounded-lg border border-[#cbd7cf] px-5 py-3 font-semibold md:flex-none md:px-6"
                >
                  Back
                </button>

                <button
                  disabled={
                    !fullName.trim() ||
                    !email.trim() ||
                    !emailVerified ||
                    !authorised ||
                    !authenticityAccepted ||
                    !termsAccepted
                  }
                  onClick={() => goTo("review")}
                  className="rounded-lg bg-[#087f5b] px-6 py-3 font-semibold text-white disabled:opacity-40"
                >
                  Review Details
                </button>
              </div>
            </>
          )}

{step === "review" && (
            <>
              <h2 className="text-2xl font-bold">
                Review your details
              </h2>

              <p className="mt-2 text-sm leading-5 text-[#607067] md:hidden">
                Check your details before submitting.
              </p>

              <p className="mt-3 hidden leading-7 text-[#607067] md:block">
                {isMediaService
                  ? mediaItems.some(
                      (item) => item.file !== null
                    )
                    ? "Please check your information before submitting. Your audio or video files will only be uploaded after you press Submit Enquiry."
                    : "Please check your information before submitting your enquiry."
                  : "Please check your information before submitting. Your documents will only be uploaded after you press Submit Enquiry."}
              </p>
              <div className="mt-4 divide-y divide-[#e5ebe7] rounded-2xl border border-[#dce6df] md:mt-8">
                <ReviewRow
                  label={
                    isMediaService
                      ? "Service"
                      : "Document"
                  }
                  value={documentType}
                  onEdit={() => goTo("document")}
                />
                <ReviewRow
                  label="Language"
                  value={[sourceLanguage, targetLanguage].join(" \u2192 ")}
                  onEdit={() => goTo("language")}
                />

                <ReviewRow
                  label="Purpose"
                  value={purpose}
                  onEdit={() => goTo("purpose")}
                />

                <ReviewRow
                  label="Turnaround"
                  value={turnaround}
                  onEdit={() => goTo("turnaround")}
                />

                <ReviewRow
                  label="Client"
                  value={[fullName, email].join(" \u00B7 ")}
                  onEdit={() => goTo("contact")}
                />

                {isMediaService ? (
                  <>
                    {mediaItems.some(
                      (item) => item.file !== null
                    ) && (
                      <div className="px-4 py-3 md:px-5 md:py-5">
                        <div className="text-xs text-[#65736b] md:text-sm">
                          Media files
                        </div>

                        <div className="mt-2 space-y-2 md:mt-3 md:space-y-3">
                          {mediaItems
                            .filter(
                              (item) => item.file !== null
                            )
                            .map((item, index) => (
                              <div
                                key={item.id}
                                className="rounded-xl border border-[#dce6df] bg-[#f8fbf9] p-3 md:p-4"
                              >
                                <div className="font-semibold">
                                  {index + 1}. {item.file?.name}
                                </div>
                                <div className="mt-1 text-sm text-[#607067]">
                                  {item.file
                                    ? `${(item.file.size / 1024 / 1024).toFixed(2)} MB`
                                    : ""}
                                </div>
                              </div>
                            ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => goTo("document")}
                          className="mt-4 text-sm font-semibold text-[#087f5b]"
                        >
                          Edit
                        </button>
                      </div>
                    )}

                    {mediaExternalUrl.trim() !== "" && (
                      <ReviewRow
                        label="External File Link"
                        value={mediaExternalUrl}
                        onEdit={() => goTo("document")}
                      />
                    )}

                    <ReviewRow
                      label="Requested Output"
                      value={
                        mediaOutputOptions.length > 0
                          ? mediaOutputOptions.join(", ")
                          : "Not selected"
                      }
                      onEdit={() => goTo("document")}
                    />

                    {mediaNotes.trim() !== "" && (
                      <ReviewRow
                        label="Additional Requirements"
                        value={mediaNotes}
                        onEdit={() => goTo("document")}
                      />
                    )}
                  </>
                ) : (
                  <div className="px-4 py-3 md:px-5 md:py-5">
                    <div className="text-xs text-[#65736b] md:text-sm">
                      Documents
                    </div>

                    <div className="mt-2 space-y-2 md:mt-3 md:space-y-3">
                      {documentItems
                        .filter(
                          (item) => item.file !== null
                        )
                        .map((item, index) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-[#dce6df] bg-[#f8fbf9] p-3 md:p-4"
                          >
                            <div className="font-semibold">
                              {index + 1}. {item.file?.name}
                            </div>

                            {item.documentType && (
                              <div className="mt-1 text-sm text-[#607067]">
                                Type: {item.documentType}
                              </div>
                            )}

                            {item.pageCount && (
                              <div className="mt-1 text-sm text-[#607067]">
                                Pages: {item.pageCount}
                              </div>
                            )}

                            {item.label && (
                              <div className="mt-1 text-sm text-[#607067]">
                                Notes: {item.label}
                              </div>
                            )}
                          </div>
                        ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => goTo("upload")}
                      className="mt-4 text-sm font-semibold text-[#087f5b]"
                    >
                      Edit
                    </button>
                  </div>
                )}
              </div>

              {submissionError && (
                <div className="mt-6 rounded-xl bg-[#fff0ed] px-5 py-4 text-sm font-medium text-[#9a3f2f]">
                  {submissionError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  onClick={() => goTo("contact")}
                  className="rounded-lg border border-[#cbd7cf] px-6 py-3 font-semibold"
                >
                  Back
                </button>

                <button
                  disabled={!canSubmit || submitting}
                  onClick={submitEnquiry}
                  className="rounded-lg bg-[#087f5b] px-6 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting
                    ? uploadStatus || "Submitting securely..."
                    : "Submit Enquiry"}
                </button>
              </div>
            </>
          )}

          {pricingOptionsError && (
            <div className="mb-6 rounded-xl bg-[#fff0ed] px-4 py-3 text-sm text-[#9a3f2f]">
              {pricingOptionsError}
            </div>
          )}

          {step === "result" && result && (
            <>
              {result.requiresManualReview ? (
                <>
                  <div className="inline-flex rounded-full bg-[#fff4d8] px-4 py-2 text-sm font-semibold text-[#8a6418]">
                    Professional Review Required
                  </div>

                  <h2 className="mt-5 text-3xl font-bold">
                    Your document has been submitted for review
                  </h2>

                  <p className="mt-4 max-w-2xl leading-7 text-[#607067]">
                    A member of our team will review the document before a
                    final price and turnaround time are confirmed.
                  </p>

                  <p className="mt-4 font-semibold">
                    No payment will be taken until you have received and
                    approved the quotation.
                  </p>
                </>
              ) : (
                <>
                  <div className="inline-flex rounded-full bg-[#eaf8f0] px-3 py-1.5 text-xs font-semibold text-[#087f5b] md:px-4 md:py-2 md:text-sm">
                    Quotation Available
                  </div>

                  <h2 className="mt-3 text-2xl font-bold md:mt-5 md:text-3xl">
                    <span className="md:hidden">
                      Your quotation
                    </span>
                    <span className="hidden md:inline">
                      Your translation quotation
                    </span>
                  </h2>

                  <div className="mt-4 rounded-2xl border border-[#dae6de] bg-[#f9fbfa] p-4 md:mt-8 md:p-6">
                    <div className="text-xs text-[#66736c] md:text-sm">
                      Indicative total
                    </div>

                    <div className="mt-1 text-3xl font-bold text-[#087f5b] md:text-4xl">
                      {typeof result.amount === "number"
                        ? formatPrice(result.amount)
                        : "Manual review"}
                    </div>

                    <p className="mt-2 text-sm leading-5 text-[#66736c] md:mt-4 md:leading-6">
                      <span className="md:hidden">
                        Stored temporarily until you decide whether to proceed.
                      </span>
                      <span className="hidden md:inline">
                        Your document is stored temporarily while you decide whether to proceed.
                      </span>
                    </p>
                  </div>

                  {submissionError && (
                    <div className="mt-6 rounded-xl bg-[#fff0ed] px-5 py-4 text-sm font-medium text-[#9a3f2f]">
                      {submissionError}
                    </div>
                  )}

                  <button
                    onClick={proceedToPayment}
                    disabled={submitting || !result.enquiryId}
                    className="mt-4 w-full rounded-lg bg-[#087f5b] px-5 py-3 font-semibold text-white transition hover:bg-[#066a4c] disabled:cursor-not-allowed disabled:opacity-40 md:mt-6 md:w-auto md:px-6 md:py-4"
                  >
                    {submitting
                      ? "Opening secure payment..."
                      : "Proceed to Secure Payment"}
                  </button>


                  <div className="mt-4 rounded-xl border border-[#cfe1d6] bg-[#f4faf6] p-4 text-sm leading-5 md:mt-8 md:p-5 md:text-base md:leading-normal">
                    <span className="md:hidden">
                      <strong>Next:</strong> continue to secure payment. Your order number is created after payment is confirmed.
                    </span>
                    <span className="hidden md:inline">
                      <strong>Next stage:</strong> we will connect secure
                      payment. An official GLOBAL TRANSLATION HUB order number
                      will only be created after payment has been confirmed.
                    </span>
                  </div>
                </>
              )}

              <div className="mt-4 rounded-2xl border border-[#e1e7e3] p-4 md:mt-8 md:p-6">
                <h3 className="font-bold">Submitted enquiry</h3>

                <p className="mt-3 text-sm leading-6 text-[#607067]">
                  Document: {documentType}
                  <br />
                  Language: {sourceLanguage} {"\u2192"} {targetLanguage}
                  <br />
                  Purpose: {purpose}
                  <br />
                  Turnaround: {turnaround}
                </p>
              </div>

              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  onClick={() => {
                    setResult(null);
                    setSubmissionError("");
                    goTo("turnaround");
                  }}
                  className="rounded-lg border border-[#087f5b] px-6 py-3 font-semibold text-[#087f5b]"
                >
                  Edit Quote Details
                </button>

                <button
                  onClick={restart}
                  className="rounded-lg border border-[#cbd7cf] px-6 py-3 font-semibold"
                >
                  Start New Enquiry
                </button>

                <a
                  href="/"
                  className="rounded-lg bg-[#087f5b] px-6 py-3 font-semibold text-white"
                >
                  Return to Home
                </a>
              </div>
            </>
          )}
        </section>

        <div className="mt-8 rounded-2xl border border-[#e0e7e2] bg-white p-5 text-sm leading-6 text-[#65736b]">
          <strong className="text-[#203027]">
            Source document authenticity:
          </strong>{" "}
          GLOBAL TRANSLATION HUB provides translation services on the basis of
          documents supplied by the client. Translation certification does
          not authenticate or verify the source document itself.
        </div>
      </div>
    </main>
  );
}

function ReviewRow({
  label,
  value,
  onEdit,
}: {
  label: string;
  value: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 md:gap-5 md:p-5">
      <div>
        <div className="text-xs text-[#6a776f] md:text-sm">{label}</div>
        <div className="mt-0.5 text-sm font-semibold md:mt-1 md:text-base">{value}</div>
      </div>

      <button
        onClick={onEdit}
        className="shrink-0 text-sm font-semibold text-[#087f5b] hover:underline"
      >
        Edit
      </button>
    </div>
  );
}
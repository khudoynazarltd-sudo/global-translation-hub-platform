import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { buildCertificateHtml } from "@/lib/certificate/build-certificate-html";

import { renderCertificatePdf } from "@/lib/certificate/render-certificate-pdf";

import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";

import fs from "fs/promises";
import path from "path";

import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import QRCode from "qrcode";
import { getPublicAppUrl } from "@/lib/public-app-url";
import { sortDocuments } from "@/lib/documents/sort-documents";
import { cleanBytesForBundle } from "@/lib/files/sanitize-file";

export const runtime = "nodejs";

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;



async function loadBrandingFile(
  filename: string
) {
  const filePath = path.join(
    process.cwd(),
    "public",
    "branding",
    filename
  );

  return fs.readFile(filePath);
}

export async function POST(
  _request: Request,
  context: {
    params: Promise<{ id: string }>;
  }
) {
  await requireAdmin();

  const { id: orderId } =
    await context.params;

  try {
    const { data: order, error: orderError } =
      await supabaseAdmin
        .from("orders")
        .select(`
          id,
          order_reference,
          enquiry_id,
          status
        `)
        .eq("id", orderId)
        .maybeSingle();

    if (orderError || !order) {
      return NextResponse.json(
        {
          ok: false,
          message: "Order not found.",
        },
        { status: 404 }
      );
    }

    const {
      data: certificate,
      error: certificateError,
    } = await supabaseAdmin
      .from("certificates")
      .select("*")
      .eq("order_id", order.id)
      .maybeSingle();

    if (
      certificateError ||
      !certificate
    ) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Certificate not found.",
        },
        { status: 404 }
      );
    }

    if (
      !["approved", "issued"].includes(
        certificate.status
      )
    ) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "The certificate must be approved before a certified bundle can be generated.",
        },
        { status: 400 }
      );
    }

    /*
      Preserve the original certification date when a
      certificate that has already been issued is
      regenerated. QR verification shows this date, so it
      must match the date printed on previously issued copies.
    */
    const wasIssuedBefore =
      certificate.status === "issued" ||
      Boolean(certificate.bundle_storage_path);

    const certificationDate =
      wasIssuedBefore &&
      certificate.certification_date
        ? certificate.certification_date
        : new Date()
            .toISOString()
            .slice(0, 10);

    const dateReturned =
      wasIssuedBefore &&
      certificate.date_returned
        ? certificate.date_returned
        : certificationDate;

    const {
      data: certificateForBundle,
      error: certificateDateError,
    } = await supabaseAdmin
      .from("certificates")
      .update({
        date_returned:
          dateReturned,

        certification_date:
          certificationDate,

        updated_at:
          new Date().toISOString(),
      })
      .eq(
        "id",
        certificate.id
      )
      .select("*")
      .single();

    if (
      certificateDateError ||
      !certificateForBundle
    ) {
      throw new Error(
        "Unable to update certificate completion dates."
      );
    }

    const {
      data: finalDocuments,
      error: finalDocumentsError,
    } = await supabaseAdmin
      .from("documents")
      .select("*")
      .eq(
        "enquiry_id",
        order.enquiry_id
      )
      .eq(
        "status",
        "final_translation"
      );

    if (finalDocumentsError) {
      throw new Error(
        "Unable to retrieve final translation files."
      );
    }

    /*
      All PDF translation files are included, in the order
      set by the admin (sort_order), then by upload time.
    */
    const finalPdfs =
      sortDocuments(finalDocuments).filter(
        (document) =>
          document.mime_type ===
          "application/pdf"
      );

    if (finalPdfs.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "The certified bundle requires a PDF version of the final translation. If the translator uploaded only a DOCX file, please upload the corresponding PDF version before generating the bundle.",
        },
        { status: 400 }
      );
    }

    const {
      data: sourceDocuments,
      error: sourceDocumentsError,
    } = await supabaseAdmin
      .from("documents")
      .select("*")
      .eq(
        "enquiry_id",
        order.enquiry_id
      )
      .eq(
        "status",
        "order_source"
      );

    if (sourceDocumentsError) {
      throw new Error(
        "Unable to retrieve source documents."
      );
    }

    const finalPdfBytesList: Uint8Array[] = [];

    for (const finalPdf of finalPdfs) {
      const {
        data: finalFileData,
        error: finalDownloadError,
      } =
        await supabaseAdmin.storage
          .from("order-final-files")
          .download(
            finalPdf.storage_path
          );

      if (
        finalDownloadError ||
        !finalFileData
      ) {
        throw new Error(
          `Unable to download the final translation "${finalPdf.original_filename}".`
        );
      }

      // Remove metadata, including from files uploaded earlier.
      finalPdfBytesList.push(
        await cleanBytesForBundle(
          new Uint8Array(
            await finalFileData.arrayBuffer()
          ),
          `final translation "${finalPdf.original_filename}"`
        )
      );
    }

    const sortedSourceDocuments =
      sortDocuments(sourceDocuments);

    const outputDocument =
      await PDFDocument.create({
        updateMetadata: false,
      });

    // Neutral document properties only.
    outputDocument.setTitle(
      `Certified Translation ${order.order_reference}`
    );
    outputDocument.setAuthor(
      "GLOBAL TRANSLATION HUB"
    );
    outputDocument.setCreator(
      "GLOBAL TRANSLATION HUB"
    );
    outputDocument.setProducer(
      "GLOBAL TRANSLATION HUB"
    );

    const regularFont =
      await outputDocument.embedFont(
        StandardFonts.Helvetica
      );

    const boldFont =
      await outputDocument.embedFont(
        StandardFonts.HelveticaBold
      );

    const logoBytes =
      await loadBrandingFile(
        "gth-logo.png"
      );

    const watermarkBytes =
      await loadBrandingFile(
        "gth-watermark.png"
      );

    const ciolBytes =
      await loadBrandingFile(
        "ciol-member-mark.png"
      );

    const signatureBytes =
      await loadBrandingFile(
        "signature.png"
      );

    const stampBytes =
      await loadBrandingFile(
        "company-stamp.png"
      );

    const logo =
      await outputDocument.embedPng(
        logoBytes
      );

    const watermark =
      await outputDocument.embedPng(
        watermarkBytes
      );

    const ciol =
      await outputDocument.embedPng(
        ciolBytes
      );

    const signature =
      await outputDocument.embedPng(
        signatureBytes
      );

    const stamp =
      await outputDocument.embedPng(
        stampBytes
      );

    const verificationUrl =
      `${getPublicAppUrl()}/verify?reference=${encodeURIComponent(
        certificate.certificate_reference
      )}`;

    const qrDataUrl =
      await QRCode.toDataURL(
        verificationUrl,
        {
          errorCorrectionLevel: "M",
          margin: 1,
          width: 400,

          color: {
            dark: "#102B20",
            light: "#FFFFFF",
          },
        }
      );

    const qrBase64 =
      qrDataUrl.split(",")[1];

    if (!qrBase64) {
      throw new Error(
        "Unable to generate certificate verification QR code."
      );
    }

    const qrBytes =
      Buffer.from(
        qrBase64,
        "base64"
      );

    const qrImage =
      await outputDocument.embedPng(
        qrBytes
      );

    /*
      PAGE 1
      Certificate of Translation Accuracy

      Generated from the same HTML template
      used by the administrative preview.
    */

    const certificateHtml =
      await buildCertificateHtml({
        certificate:
          certificateForBundle,

        order: {
          order_reference:
            order.order_reference,
        },
      });


    const certificatePdfBytes =
      await renderCertificatePdf(
        certificateHtml
      );


    const certificatePdf =
      await PDFDocument.load(
        certificatePdfBytes
      );


    const certificatePages =
      await outputDocument.copyPages(
        certificatePdf,
        certificatePdf.getPageIndices()
      );


    for (
      const certificatePage of
      certificatePages
    ) {
      outputDocument.addPage(
        certificatePage
      );
    }


    /*
      Merge every translation PDF, in order, into one
      continuous run of pages so that watermarking and
      "Page X of N" numbering cover the whole translation.
    */
    const copiedFinalPages = [];

    for (const finalPdfBytes of finalPdfBytesList) {
      const finalTranslationPdf =
        await PDFDocument.load(
          finalPdfBytes
        );

      const pages =
        await outputDocument.copyPages(
          finalTranslationPdf,
          finalTranslationPdf.getPageIndices()
        );

      copiedFinalPages.push(...pages);
    }

    for (
      let index = 0;
      index < copiedFinalPages.length;
      index++
    ) {
      const copiedPage =
        copiedFinalPages[index];

      const {
        width,
        height,
      } = copiedPage.getSize();

      /*
        Large central brand watermark.
        Applied only to the certified translation pages.
      */

      const largeWatermarkScale =
        Math.min(
          (width * 0.56) /
            watermark.width,
          (height * 0.56) /
            watermark.height
        );

      const largeWatermarkWidth =
        watermark.width *
        largeWatermarkScale;

      const largeWatermarkHeight =
        watermark.height *
        largeWatermarkScale;

      copiedPage.drawImage(
        watermark,
        {
          x:
            (width -
              largeWatermarkWidth) /
            2,

          y:
            (height -
              largeWatermarkHeight) /
            2,

          width:
            largeWatermarkWidth,

          height:
            largeWatermarkHeight,

          opacity:
            0.075,
        }
      );

      /*
        Repeating security-paper pattern.
        This is deliberately subtle so that the
        translated text remains fully readable.
      */

      const securityLogoScale =
        Math.min(
          23 /
            watermark.width,
          23 /
            watermark.height
        );

      const securityLogoWidth =
        watermark.width *
        securityLogoScale;

      const securityLogoHeight =
        watermark.height *
        securityLogoScale;

      const securityText =
        "GLOBAL TRANSLATION HUB";

      const horizontalSpacing =
        142;

      const verticalSpacing =
        62;

      for (
        let row = -1;
        row <=
          Math.ceil(
            height /
              verticalSpacing
          ) + 1;
        row++
      ) {
        const y =
          row *
            verticalSpacing +
          14;

        const rowOffset =
          row % 2 === 0
            ? 0
            : 72;

        for (
          let x =
            -horizontalSpacing +
            rowOffset;
          x <
          width +
            horizontalSpacing;
          x +=
            horizontalSpacing
        ) {
          copiedPage.drawImage(
            watermark,
            {
              x,
              y,

              width:
                securityLogoWidth,

              height:
                securityLogoHeight,

              opacity:
                0.055,

              rotate:
                degrees(22),
            }
          );

          copiedPage.drawText(
            securityText,
            {
              x:
                x + 27,

              y:
                y + 3,

              size:
                7,

              font:
                regularFont,

              color:
                rgb(
                  0.031,
                  0.498,
                  0.357
                ),

              opacity:
                0.065,

              rotate:
                degrees(22),
            }
          );
        }
      }

      const pageStampScale =
        Math.min(
          78 / stamp.width,
          78 / stamp.height
        );

      copiedPage.drawImage(stamp, {
        x:
          width -
          stamp.width *
            pageStampScale -
          28,

        y: 24,

        width:
          stamp.width *
          pageStampScale,

        height:
          stamp.height *
          pageStampScale,

        opacity: 0.9,
      });

      /*
        Certified translation footer.
        Applied only to translation pages.
      */

      const footerLineY =
        20;

      copiedPage.drawLine({
        start: {
          x: 28,
          y:
            footerLineY +
            16,
        },

        end: {
          x:
            width -
            118,
          y:
            footerLineY +
            16,
        },

        thickness:
          0.5,

        color:
          rgb(
            0.75,
            0.82,
            0.78
          ),
      });

      copiedPage.drawText(
        "GLOBAL TRANSLATION HUB - Certified Translation",
        {
          x: 28,
          y:
            footerLineY +
            7,

          size: 6.5,

          font:
            boldFont,

          color:
            rgb(
              0.031,
              0.498,
              0.357
            ),
        }
      );

      copiedPage.drawText(
        `Order Ref: ${order.order_reference}  |  Certificate Ref: ${certificateForBundle.certificate_reference}`,
        {
          x: 28,
          y:
            footerLineY -
            1,

          size: 5.7,

          font:
            regularFont,

          color:
            rgb(
              0.28,
              0.35,
              0.31
            ),
        }
      );

      copiedPage.drawText(
        `Page ${index + 1} of ${copiedFinalPages.length}  |  globaltranslationhub.co.uk/verify`,
        {
          x: 28,
          y:
            footerLineY -
            9,

          size: 5.7,

          font:
            regularFont,

          color:
            rgb(
              0.28,
              0.35,
              0.31
            ),
        }
      );


      outputDocument.addPage(
        copiedPage
      );
    }

    /*
      LAST PAGES
      Source documents
    */

    for (
      const sourceDocument of
      sortedSourceDocuments
    ) {
      const {
        data: sourceFileData,
        error: sourceDownloadError,
      } =
        await supabaseAdmin.storage
          .from(
            "order-source-files"
          )
          .download(
            sourceDocument.storage_path
          );

      if (
        sourceDownloadError ||
        !sourceFileData
      ) {
        throw new Error(
          `Unable to download source document ${sourceDocument.id}.`
        );
      }

      // Remove metadata (GPS, capture time, author, ...) and
      // fix photo orientation, including for files uploaded earlier.
      const sourceBytes =
        await cleanBytesForBundle(
          new Uint8Array(
            await sourceFileData.arrayBuffer()
          ),
          `source document ${sourceDocument.id}`
        );

      if (
        sourceDocument.mime_type ===
        "application/pdf"
      ) {
        const sourcePdf =
          await PDFDocument.load(
            sourceBytes
          );

        const sourcePageIndices =
          sourcePdf.getPageIndices();

        const copiedSourcePages =
          await outputDocument.copyPages(
            sourcePdf,
            sourcePageIndices
          );

        for (
          const copiedPage of
          copiedSourcePages
        ) {
          outputDocument.addPage(
            copiedPage
          );
        }

        continue;
      }

      if (
        sourceDocument.mime_type ===
          "image/jpeg" ||
        sourceDocument.mime_type ===
          "image/png"
      ) {
        const image =
          sourceDocument.mime_type ===
          "image/png"
            ? await outputDocument.embedPng(
                sourceBytes
              )
            : await outputDocument.embedJpg(
                sourceBytes
              );

        const imagePage =
          outputDocument.addPage([
            A4_WIDTH,
            A4_HEIGHT,
          ]);

        const maxWidth =
          A4_WIDTH - 70;

        const maxHeight =
          A4_HEIGHT - 70;

        const scale =
          Math.min(
            maxWidth / image.width,
            maxHeight / image.height,
            1
          );

        const imageWidth =
          image.width * scale;

        const imageHeight =
          image.height * scale;

        imagePage.drawImage(
          image,
          {
            x:
              (A4_WIDTH -
                imageWidth) /
              2,

            y:
              (A4_HEIGHT -
                imageHeight) /
              2,

            width:
              imageWidth,

            height:
              imageHeight,
          }
        );

        continue;
      }

      throw new Error(
        `Unsupported source document format: ${sourceDocument.mime_type}`
      );
    }

    const bundleBytes =
      await outputDocument.save();

    const bundleVersion =
      new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}Z$/, "")
        .replace("T", "-");

    const storagePath =
      `${order.order_reference}/` +
      `${order.order_reference}-Certified-Translation-${bundleVersion}-${randomUUID()}.pdf`;

    /*
      If an older bundle exists for this certificate,
      overwrite the approved bundle.
    */

    const {
      error: uploadError,
    } =
      await supabaseAdmin.storage
        .from("certified-bundles")
        .upload(
          storagePath,
          bundleBytes,
          {
            contentType:
              "application/pdf",

            upsert: false,
          }
        );

    if (uploadError) {
      console.error(
        "Certified bundle upload failed:",
        uploadError
      );

      throw new Error(
        "Unable to store certified bundle."
      );
    }

    const {
      data: issuedCertificate,
      error: updateError,
    } = await supabaseAdmin
      .from("certificates")
      .update({
        status: "issued",

        bundle_storage_path:
          storagePath,

        updated_at:
          new Date().toISOString(),
      })
      .eq(
        "id",
        certificateForBundle.id
      )
      .select("*")
      .single();

    if (
      updateError ||
      !issuedCertificate
    ) {
      throw new Error(
        "Unable to update certificate record."
      );
    }

    return NextResponse.json({
      ok: true,

      certificate:
        issuedCertificate,

      storagePath,
    });
  } catch (error) {
    console.error(
      "Certified bundle generation failed:",
      error
    );

    return NextResponse.json(
      {
        ok: false,

        message:
          error instanceof Error
            ? error.message
            : "Unable to generate certified bundle.",
      },
      { status: 500 }
    );
  }
}
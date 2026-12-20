from collections.abc import AsyncIterator
import logging

from fastapi import HTTPException, Request, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024  # Allow for the multipart envelope.

# Malformed multipart headers can appear in the decoder's diagnostics.
logging.getLogger("python_multipart.multipart").disabled = True


async def pdf_upload(request: Request) -> AsyncIterator[UploadFile]:
    media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if media_type != "multipart/form-data":
        raise HTTPException(415, detail={"code": "expected_multipart"})

    async def limited_stream():
        received = 0
        async for chunk in request.stream():
            received += len(chunk)
            if received > MAX_BODY_BYTES:
                raise HTTPException(413, detail={"code": "pdf_too_large"})
            yield chunk

    parser = MultiPartParser(request.headers, limited_stream(), max_files=1, max_fields=0)
    # No part can reach the rollover threshold, even without Content-Length.
    parser.spool_max_size = MAX_BODY_BYTES
    try:
        form = await parser.parse()
    except (MultiPartException, ValueError):
        raise HTTPException(422, detail={"code": "invalid_multipart"}) from None

    try:
        file = form.get("file")
        if file is None or isinstance(file, str):
            raise HTTPException(422, detail={"code": "expected_file"})
        if file.size is not None and file.size > MAX_FILE_BYTES:
            raise HTTPException(413, detail={"code": "pdf_too_large"})
        if file.content_type != "application/pdf":
            raise HTTPException(415, detail={"code": "expected_pdf"})
        yield file
    finally:
        await form.close()

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, RedirectResponse

from config import STATIC_DIR

router = APIRouter()

PAGE_HEADERS = {
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
}


@router.get("/")
def home():
    return FileResponse(STATIC_DIR / "home.html", headers=PAGE_HEADERS)


@router.get("/dashboard")
def dashboard(request: Request):
    # The per-disease dashboard was retired in favour of the individual
    # workspace; old links and bookmarks keep their query parameters.
    query = request.url.query
    return RedirectResponse(f"/individual?{query}" if query else "/individual", status_code=302)


@router.get("/individual")
def individual_workspace():
    return FileResponse(STATIC_DIR / "workspace.html", headers=PAGE_HEADERS)


@router.get("/about")
def about():
    return FileResponse(STATIC_DIR / "about.html", headers=PAGE_HEADERS)


@router.get("/cohort-analysis")
def cohort_analysis_page():
    return FileResponse(STATIC_DIR / "cohort_analysis.html", headers=PAGE_HEADERS)


@router.get("/favicon.ico")
def favicon():
    return FileResponse(STATIC_DIR / "favicon.svg", media_type="image/svg+xml")

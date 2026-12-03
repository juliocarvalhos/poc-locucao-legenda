from django.urls import include, path

urlpatterns = [
    path('api/', include('studio.urls')),
    path('media/', include('studio.media_urls')),
]

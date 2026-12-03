from django.urls import path

from studio import views

urlpatterns = [
    path('config/', views.ConfigView.as_view()),
    path('voices/', views.VoicesView.as_view()),
    path('narrations/', views.NarrationListView.as_view()),
    path('narrations/example/', views.ExampleNarrationView.as_view()),
    path('narrations/<int:pk>/', views.NarrationDetailView.as_view()),
    path('narrations/<int:pk>/video/', views.NarrationVideoView.as_view()),
    path('narrations/<int:pk>/renders/', views.NarrationRenderView.as_view()),
]

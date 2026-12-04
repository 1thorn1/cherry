package com.cherry.attachment;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AttachmentRepository extends JpaRepository<Attachment, Long> {
    List<Attachment> findByMilestoneIdAndUserIdAndDeletedAtIsNullOrderByCreatedAtAsc(Long milestoneId, Long userId);

    Optional<Attachment> findByIdAndUserIdAndDeletedAtIsNull(Long id, Long userId);
}
